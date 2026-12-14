import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { ChallengeSeed } from '@elzero/shared';
import { auditEventSchema } from '@elzero/shared';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import * as databasePackage from './index.js';
import { createChallengeStore } from './challenges.js';
import { reverseXp as reverseDirectly } from './xp.js';
import { createTestDatabase } from './testing.js';

// #37 (37c) AC4-AC16: the admin_private functions of migration
// 0027_admin_actions, called as elzero_api like the API does
// (operator_revoke_certificate and approve_rubric as the owner), the new
// ChallengeStore.reverseAsAdmin (AC8, with the #130 fixtures of
// challenges.test.ts) and the store in packages/database/src/admin-actions.ts.
// Contract (beyond the spec):
// - xp_ledger_of and certificate_of return jsonb (an object, or SQL null);
//   rubric_versions returns a jsonb array, newest version first.
// - ChallengeStore.reverseAsAdmin(adminId, learnerId, ledgerId, reason)
//   resolves to { outcome: 'reversed' | 'unchanged', occurredAt, xpDelta,
//   challenges } where challenges is the ChallengeReconciliation list of
//   reconcile (#130); a database refusal rejects and writes nothing.
// - createAdminActionStore(db, challenges) is exported from the package
//   index with xpLedger(actor, learner) -> { balance, rows, more },
//   reverseXp(actor, { userId, ledgerId, reason }) -> the reverseAsAdmin
//   result, certificate(actor, { userId } | { code }) -> the certificate or
//   null, revokeCertificate(actor, { userId, reason }) -> { outcome,
//   occurredAt, revokedAt } and rubrics(actor) -> the version list. Known
//   failures are thrown as an error whose `code` is one of the 37a codes or
//   'not_found' | 'not_reversible' (AdminRoleError if exported).
// - createAdminRoleStore(db).auditFeed maps the three new actions and the
//   xpLedgerId, xpDelta and rubricVersion fields (shared auditEventSchema).
// Stores are read through the namespace so their absence fails each store
// test on its own.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
let database: Db;
let versionId = '';
let itemSeq = 0;

const S = 'admin_private';
const query = (d: Db, text: string, params: unknown[] = []) =>
  d.client.query<Row>(text, params);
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
// The API connects as elzero_api.
async function asApi<T>(fn: () => Promise<T>, d = database) {
  await d.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await d.client.exec('set session authorization postgres');
  }
}
const fails = (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, new RegExp(`\\badmin_${code}\\b`));
const time = (value: unknown) => new Date(value as string).getTime();

const reason = 'Grading mistake on the HTML task';
const alphabet = '0123456789abcdefghjkmnpqrstvwxyz';
const newCode = () =>
  [...randomBytes(32)].map((b) => alphabet[b % 32]).join('');
const display = (code: string) =>
  (code.toUpperCase().match(/.{1,4}/g) ?? []).join('-');

async function setUp(d: Db) {
  const one = async (text: string, params: unknown[] = []) =>
    (await query(d, text, params)).rows[0].id as string;
  const track = await one(
    `insert into public.tracks (key) values ('front-end') returning id`,
  );
  const version = await one(
    `insert into public.content_versions (track_id, label) values ($1, 'v') returning id`,
    [track],
  );
  const stage = await one(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'base', 1, 'base') returning id`,
    [version],
  );
  return { version, stage };
}

before(async () => {
  database = await createTestDatabase();
  ({ version: versionId } = await setUp(database));
});
after(() => database.close());

async function user(d = database) {
  const id = randomUUID();
  await query(d, 'insert into auth.users (id) values ($1)', [id]);
  return id;
}
const operator = (
  target: string,
  role: string,
  enabled: boolean,
  d = database,
) =>
  query(d, `select ${S}.operator_set_role($1, $2, $3, 'Local setup')`, [
    target,
    role,
    enabled,
  ]);
async function admin(d = database) {
  const id = await user(d);
  await operator(id, 'admin', true, d);
  return id;
}
async function withRole(role: string, d = database) {
  const id = await user(d);
  await operator(id, role, true, d);
  return id;
}

// --- Fixtures: ledger rows and certificates, written as the owner ------------------

let seq = 0;
async function award(
  u: string,
  kind = 'assignment_pass',
  xp = 20,
  createdAt: string | null = null,
  d = database,
) {
  return (
    await query(
      d,
      `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version, xp, created_at)
       values ($1, 'award', $2, $3, 1, $4, coalesce($5::timestamptz, now())) returning id`,
      [u, kind, `src-${++seq}`, xp, createdAt],
    )
  ).rows[0].id as string;
}
// A reversal outside the admin path (owner, like a manual correction).
const reverseRow = (u: string, id: string, reviewer: string, d = database) =>
  query(d, `select xp_private.reverse($1, $2, 'grading mistake', $3)`, [
    u,
    id,
    reviewer,
  ]);
const ledger = async (u: string, d = database) =>
  (
    await query(
      d,
      `select id, entry_kind, event_kind, source_id, award_version, xp,
              reverses_id, reason, reviewer_id, created_at
         from public.xp_ledger where user_id = $1 order by created_at, id`,
      [u],
    )
  ).rows;
const audit = async (target: string, d = database) =>
  (
    await query(
      d,
      `select action, actor_id, operator_name, target_user_id, role, reason,
              xp_ledger_id, xp_delta, certificate_id, rubric_version, occurred_at
         from ${S}.audit_events where target_user_id = $1 order by seq`,
      [target],
    )
  ).rows;
const auditCount = async (d = database) =>
  Number(
    (await query(d, `select count(*)::int n from ${S}.audit_events`)).rows[0].n,
  );
async function certificate(u: string, d = database, version = versionId) {
  const code = newCode();
  const id = (
    await query(
      d,
      `insert into public.certificates (user_id, content_version_id, verification_code, printed_name)
       values ($1, $2, $3, 'Eslam Bahaa') returning id`,
      [u, version, code],
    )
  ).rows[0].id as string;
  return { id, code };
}
const certificateRow = async (u: string, d = database) =>
  (
    await query(
      d,
      `select id, status, revoked_at, verification_code from public.certificates where user_id = $1`,
      [u],
    )
  ).rows[0];

// --- The functions, as elzero_api -------------------------------------------------

type LedgerView = {
  balance: number;
  rows: Row[];
  more: boolean;
};
const xpOf = async (
  actor: string | null,
  learner: string | null,
  max: number | null = 100,
  d = database,
) =>
  (
    await api(
      `select ${S}.xp_ledger_of($1, $2, $3) r`,
      [actor, learner, max],
      d,
    )
  ).rows[0].r as LedgerView;
type Outcome = Record<string, unknown>;
const reverse = async (
  actor: string | null,
  learner: string | null,
  ledgerId: string | null,
  why: string | null = reason,
  d = database,
) =>
  (
    await api(
      `select * from ${S}.reverse_xp($1, $2, $3, $4)`,
      [actor, learner, ledgerId, why],
      d,
    )
  ).rows as Outcome[];
const certificateOf = async (
  actor: string | null,
  learner: string | null,
  code: string | null,
  d = database,
) =>
  (
    await api(
      `select ${S}.certificate_of($1, $2, $3) r`,
      [actor, learner, code],
      d,
    )
  ).rows[0].r as Row | null;
const revoke = async (
  actor: string | null,
  learner: string | null,
  why: string | null = reason,
  d = database,
) =>
  (
    await api(
      `select * from ${S}.revoke_certificate($1, $2, $3)`,
      [actor, learner, why],
      d,
    )
  ).rows as Outcome[];
const operatorRevoke = async (
  code: string | null,
  why: string | null,
  d = database,
) =>
  (
    await query(d, `select ${S}.operator_revoke_certificate($1, $2) r`, [
      code,
      why,
    ])
  ).rows[0].r as boolean;
const rubricsOf = async (actor: string | null, d = database) =>
  (await api(`select ${S}.rubric_versions($1) r`, [actor], d)).rows[0]
    .r as Row[];

const invalidReasons: [string, string | null][] = [
  ['null', null],
  ['empty', ''],
  ['2 characters', 'ab'],
  ['501 characters', 'x'.repeat(501)],
  ['blank', '     '],
  ['leading space', ' Grading mistake'],
  ['trailing space', 'Grading mistake '],
  ['line feed', 'Grading\nmistake'],
  ['zero-width space', 'Grading\u200bmistake'],
  ['right-to-left override', 'Grading\u202emistake'],
  ['Arabic letter mark', 'Grading\u061cmistake'],
  ['byte order mark', 'Grading\ufeffmistake'],
  ['not NFC', 'Cafe\u0301 team'],
];

// --- AC4: admins only ---------------------------------------------------------------

test('AC4: every admin function refuses a learner, editor, publisher, reviewer and moderator with admin_forbidden and writes nothing', async () => {
  const learner = await user();
  const row = await award(learner);
  await certificate(learner);
  const callers = [
    await user(),
    await withRole('editor'),
    await withRole('publisher'),
    await withRole('reviewer'),
    await withRole('moderator'),
  ];
  const rows = await ledger(learner);
  const cert = await certificateRow(learner);
  const events = await auditCount();
  for (const caller of callers) {
    await fails(xpOf(caller, learner), 'forbidden');
    await fails(reverse(caller, learner, row), 'forbidden');
    await fails(certificateOf(caller, learner, null), 'forbidden');
    await fails(revoke(caller, learner), 'forbidden');
    await fails(rubricsOf(caller), 'forbidden');
  }
  assert.deepEqual(await ledger(learner), rows);
  assert.deepEqual(await certificateRow(learner), cert);
  assert.equal(await auditCount(), events);
});

test('AC4: a non-admin is refused before the reason, self and target checks', async () => {
  const learner = await user();
  const own = await award(learner);
  await certificate(learner);
  await fails(reverse(learner, learner, own, 'ab'), 'forbidden');
  await fails(reverse(learner, learner, randomUUID(), 'ab'), 'forbidden');
  await fails(revoke(learner, learner, 'ab'), 'forbidden');
  await fails(xpOf(learner, randomUUID()), 'forbidden');
  assert.equal((await certificateRow(learner)).status, 'active');
  assert.equal((await ledger(learner)).length, 1);
});

test('AC4: a revoked admin is refused on the next call', async () => {
  const a = await admin();
  const learner = await user();
  const row = await award(learner);
  await certificate(learner);
  assert.equal((await xpOf(a, learner)).rows.length, 1);
  await operator(a, 'admin', false);
  await fails(xpOf(a, learner), 'forbidden');
  await fails(reverse(a, learner, row), 'forbidden');
  await fails(certificateOf(a, learner, null), 'forbidden');
  await fails(revoke(a, learner), 'forbidden');
  await fails(rubricsOf(a), 'forbidden');
  assert.equal((await ledger(learner)).length, 1);
  assert.equal((await certificateRow(learner)).status, 'active');
  assert.equal((await audit(learner)).length, 0);
});

test('AC4: any null argument of the write functions is admin_invalid (or admin_forbidden for a null actor)', async () => {
  const a = await admin();
  const learner = await user();
  const row = await award(learner);
  await certificate(learner);
  await assert.rejects(
    reverse(null, learner, row),
    /\badmin_(invalid|forbidden)\b/,
  );
  await fails(reverse(a, null, row), 'invalid');
  await fails(reverse(a, learner, null), 'invalid');
  await fails(reverse(a, learner, row, null), 'invalid');
  await assert.rejects(revoke(null, learner), /\badmin_(invalid|forbidden)\b/);
  await fails(revoke(a, null), 'invalid');
  await fails(revoke(a, learner, null), 'invalid');
  await assert.rejects(xpOf(null, learner), /\badmin_(invalid|forbidden)\b/);
  await fails(xpOf(a, null), 'invalid');
  assert.equal((await ledger(learner)).length, 1);
  assert.equal((await audit(learner)).length, 0);
});

// --- AC5: xp_ledger_of ----------------------------------------------------------------

const ledgerKeys = [
  'awardVersion',
  'createdAt',
  'entryKind',
  'eventKind',
  'id',
  'reversedAt',
  'reversesId',
  'reversible',
  'sourceId',
  'xp',
];

test('AC5: xp_ledger_of returns the balance and every row newest first with exactly the spec keys', async () => {
  const a = await admin();
  const learner = await user();
  const reviewer = await user();
  const pass = await award(
    learner,
    'assignment_pass',
    20,
    '2026-12-01T10:00:00Z',
  );
  const project = await award(
    learner,
    'project_accepted',
    60,
    '2026-12-02T10:00:00Z',
  );
  const placement = await award(
    learner,
    'placement_pass',
    30,
    '2026-12-03T10:00:00Z',
  );
  const challenge = await award(
    learner,
    'challenge_verified',
    25,
    '2026-12-04T10:00:00Z',
  );
  await reverseRow(learner, pass, reviewer);
  const view = await xpOf(a, learner);
  assert.equal(view.balance, 20 + 60 + 30 + 25 - 20);
  assert.equal(view.more, false);
  assert.equal(view.rows.length, 5);
  for (const row of view.rows)
    assert.deepEqual(Object.keys(row).sort(), ledgerKeys, 'row keys');
  // Newest first: the reversal (written now), then 12-04 back to 12-01.
  assert.deepEqual(
    view.rows.map((r) => r.reversesId ?? r.id),
    [pass, challenge, placement, project, pass],
  );
  const reversal = view.rows[0];
  assert.equal(reversal.entryKind, 'reversal');
  assert.equal(reversal.xp, -20);
  assert.equal(reversal.eventKind, 'assignment_pass');
  assert.equal(reversal.reversedAt, null);
  assert.equal(reversal.reversible, false);
  const byId = (id: string) => view.rows.find((r) => r.id === id)!;
  const original = byId(pass);
  assert.equal(original.entryKind, 'award');
  assert.equal(original.awardVersion, 1);
  assert.equal(typeof original.sourceId, 'string');
  assert.equal(original.reversesId, null);
  assert.equal(
    time(original.reversedAt),
    time(reversal.createdAt),
    'reversedAt is the reversal time',
  );
  assert.equal(original.reversible, false, 'already reversed');
  assert.equal(byId(project).reversible, true);
  assert.equal(byId(project).reversedAt, null);
  assert.equal(byId(placement).reversible, true);
  assert.equal(byId(challenge).reversible, false, 'challenge award');
  assert.equal(time(byId(project).createdAt), time('2026-12-02T10:00:00Z'));
  // Never the reason or the reviewer of a reversal.
  const text = JSON.stringify(view);
  assert.ok(!text.includes('grading mistake'), 'no reason');
  assert.ok(!text.includes(reviewer), 'no reviewer id');
  assert.doesNotMatch(text, /reviewer_?id|"reason"/i);
});

test('AC5: rows with the same time are ordered by id descending', async () => {
  const a = await admin();
  const learner = await user();
  const at = '2026-11-01T08:00:00Z';
  const ids = [
    await award(learner, 'assignment_pass', 20, at),
    await award(learner, 'assignment_pass', 20, at),
    await award(learner, 'assignment_pass', 20, at),
  ];
  const view = await xpOf(a, learner);
  assert.deepEqual(
    view.rows.map((r) => r.id),
    [...ids].sort().reverse(),
  );
});

test('AC5: an admin may read their own ledger, where nothing is reversible', async () => {
  const a = await admin();
  await award(a, 'assignment_pass', 20);
  await award(a, 'project_accepted', 60);
  const view = await xpOf(a, a);
  assert.equal(view.balance, 80);
  assert.equal(view.rows.length, 2);
  assert.ok(view.rows.every((r) => r.reversible === false));
});

test('AC5: more is false at 100 rows and true at 101; the balance counts every row; max_rows is clamped to 1-100', async () => {
  const a = await admin();
  const bulk = async (u: string, n: number) =>
    q(
      `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version, xp, created_at)
       select $1, 'award', 'assignment_pass', 'bulk-' || g, 1, 1,
              timestamptz '2026-01-01T00:00:00Z' + g * interval '1 minute'
         from generate_series(1, $2::int) g`,
      [u, n],
    );
  const hundred = await user();
  await bulk(hundred, 100);
  const full = await xpOf(a, hundred);
  assert.equal(full.rows.length, 100);
  assert.equal(full.more, false);
  assert.equal(full.balance, 100);
  const more = await user();
  await bulk(more, 101);
  const cut = await xpOf(a, more);
  assert.equal(cut.rows.length, 100);
  assert.equal(cut.more, true);
  assert.equal(cut.balance, 101, 'balance over all rows');
  assert.equal(cut.rows[0].sourceId, 'bulk-101', 'newest first');
  assert.equal(cut.rows[99].sourceId, 'bulk-2');
  const one = await xpOf(a, more, 0);
  assert.equal(one.rows.length, 1, 'max_rows 0 is clamped to 1');
  assert.equal(one.more, true);
  assert.equal((await xpOf(a, more, 5000)).rows.length, 100);
  assert.equal((await xpOf(a, more, 3)).rows.length, 3);
});

test('AC5: an unknown learner is admin_target_not_found; a learner with no rows has balance 0', async () => {
  const a = await admin();
  await fails(xpOf(a, randomUUID()), 'target_not_found');
  const empty = await xpOf(a, await user());
  assert.deepEqual(
    { balance: empty.balance, rows: empty.rows, more: empty.more },
    { balance: 0, rows: [], more: false },
  );
});

// --- AC6: reverse_xp ---------------------------------------------------------------------

test('AC6: reverse_xp reverses an assignment_pass, project_accepted and placement_pass award with one ledger row and one audit row', async () => {
  const a = await admin();
  for (const [kind, xp] of [
    ['assignment_pass', 20],
    ['project_accepted', 60],
    ['placement_pass', 30],
  ] as const) {
    const learner = await user();
    const row = await award(learner, kind, xp);
    const [result] = await reverse(a, learner, row);
    assert.equal(result.outcome, 'reversed', kind);
    assert.equal(result.xp_delta, -xp, kind);
    assert.ok(
      Date.now() - time(result.occurred_at) < 60_000,
      `${kind} occurred_at`,
    );
    const rows = await ledger(learner);
    assert.equal(rows.length, 2, kind);
    const reversal = rows.find((r) => r.reverses_id === row)!;
    assert.equal(reversal.entry_kind, 'reversal');
    assert.equal(reversal.event_kind, kind);
    assert.equal(reversal.xp, -xp);
    // The learner can read this row: the fixed text, never the admin's.
    assert.equal(reversal.reason, 'admin reversal');
    assert.equal(reversal.reviewer_id, a);
    const events = await audit(learner);
    assert.equal(events.length, 1, kind);
    const [event] = events;
    assert.equal(event.action, 'xp.reverse');
    assert.equal(event.actor_id, a);
    assert.equal(event.operator_name, null);
    assert.equal(event.target_user_id, learner);
    assert.equal(event.role, null);
    assert.equal(event.reason, reason);
    assert.equal(event.xp_ledger_id, row);
    assert.equal(event.xp_delta, -xp);
    assert.equal(event.certificate_id, null);
    assert.equal(event.rubric_version, null);
    assert.equal(time(event.occurred_at), time(result.occurred_at));
  }
});

test('AC6: a repeat returns unchanged with no new ledger or audit row', async () => {
  const a = await admin();
  const b = await admin();
  const learner = await user();
  const row = await award(learner);
  assert.equal((await reverse(a, learner, row))[0].outcome, 'reversed');
  const rows = await ledger(learner);
  for (const actor of [a, b])
    assert.deepEqual(await reverse(actor, learner, row, 'Second attempt'), [
      { outcome: 'unchanged', occurred_at: null, xp_delta: null },
    ]);
  assert.deepEqual(await ledger(learner), rows);
  assert.equal((await audit(learner)).length, 1);
});

test('AC6: an award reversed outside the admin path is unchanged, with no audit row', async () => {
  const a = await admin();
  const learner = await user();
  const row = await award(learner);
  await reverseRow(learner, row, await user());
  assert.deepEqual(await reverse(a, learner, row), [
    { outcome: 'unchanged', occurred_at: null, xp_delta: null },
  ]);
  assert.equal((await ledger(learner)).length, 2);
  assert.equal((await audit(learner)).length, 0);
});

// --- AC7: reverse_xp refusals ---------------------------------------------------------------

test("AC7: another learner's row and an unknown row are admin_not_found", async () => {
  const a = await admin();
  const learner = await user();
  const other = await user();
  const theirs = await award(other);
  await award(learner);
  const before = [await ledger(learner), await ledger(other)];
  await fails(reverse(a, learner, theirs), 'not_found');
  await fails(reverse(a, learner, randomUUID()), 'not_found');
  assert.deepEqual([await ledger(learner), await ledger(other)], before);
  assert.equal((await audit(learner)).length + (await audit(other)).length, 0);
});

test('AC7: a reversal row and a challenge_verified award are admin_not_reversible', async () => {
  const a = await admin();
  const learner = await user();
  const pass = await award(learner);
  const challenge = await award(learner, 'challenge_verified', 25);
  await reverseRow(learner, pass, await user());
  const reversal = (await ledger(learner)).find((r) => r.reverses_id === pass)!;
  const rows = await ledger(learner);
  await fails(reverse(a, learner, String(reversal.id)), 'not_reversible');
  await fails(reverse(a, learner, challenge), 'not_reversible');
  assert.deepEqual(await ledger(learner), rows);
  assert.equal((await audit(learner)).length, 0);
});

test("AC7: an admin's own XP is admin_self_change; the reason is checked first", async () => {
  const a = await admin();
  const own = await award(a);
  // The admin's own role.grant row (the fixture) is already there.
  const granted = (await audit(a)).length;
  await fails(reverse(a, a, own), 'self_change');
  await fails(reverse(a, a, own, 'ab'), 'invalid');
  assert.equal((await ledger(a)).length, 1);
  assert.equal((await audit(a)).length, granted);
});

test('AC7: an invalid reason is admin_invalid and changes nothing', async () => {
  const a = await admin();
  const learner = await user();
  const row = await award(learner);
  for (const [name, why] of invalidReasons)
    await fails(reverse(a, learner, row, why), 'invalid').catch((error) => {
      throw new Error(`${name}: ${String(error)}`);
    });
  assert.equal((await ledger(learner)).length, 1);
  assert.equal((await audit(learner)).length, 0);
  // Arabic, inner no-break spaces and 500 characters are fine.
  for (const why of [
    'خطأ في التصحيح',
    'Grading\u00a0mistake',
    'y'.repeat(500),
  ]) {
    const fresh = await award(learner);
    assert.equal(
      (await reverse(a, learner, fresh, why))[0].outcome,
      'reversed',
    );
  }
});

// --- AC9: concurrent reversals -----------------------------------------------------------------

test('AC9: two concurrent reversals of one award give one reversed, one unchanged, one negative row and one audit row', async () => {
  const a = await admin();
  const b = await admin();
  const learner = await user();
  const row = await award(learner);
  await database.client.exec('set session authorization elzero_api');
  let outcomes: string[];
  try {
    const call = (actor: string) =>
      q(`select outcome from ${S}.reverse_xp($1, $2, $3, $4)`, [
        actor,
        learner,
        row,
        reason,
      ]);
    const results = await Promise.all([call(a), call(b)]);
    outcomes = results.map((r) => String(r.rows[0].outcome));
  } finally {
    await database.client.exec('set session authorization postgres');
  }
  assert.deepEqual(outcomes.sort(), ['reversed', 'unchanged']);
  assert.equal(
    (await ledger(learner)).filter((r) => r.reverses_id === row).length,
    1,
  );
  assert.equal((await audit(learner)).length, 1);
});

// --- AC10: certificate_of ----------------------------------------------------------------------

const certificateKeys = [
  'contentVersionId',
  'issuedAt',
  'printedName',
  'revokedAt',
  'status',
  'userId',
  'verificationCode',
];

test('AC10: certificate_of finds a certificate by user id or canonical code, with exactly the spec keys and never the row id', async () => {
  const a = await admin();
  const learner = await user();
  const { id, code } = await certificate(learner);
  const byUser = await certificateOf(a, learner, null);
  assert.ok(byUser, 'found by user id');
  assert.deepEqual(Object.keys(byUser).sort(), certificateKeys);
  assert.equal(byUser.userId, learner);
  assert.equal(byUser.verificationCode, code);
  assert.equal(byUser.printedName, 'Eslam Bahaa');
  assert.equal(byUser.status, 'active');
  assert.equal(byUser.revokedAt, null);
  assert.equal(byUser.contentVersionId, versionId);
  assert.ok(Date.now() - time(byUser.issuedAt) < 60_000);
  assert.deepEqual(await certificateOf(a, null, code), byUser);
  assert.ok(!JSON.stringify(byUser).includes(id), 'no row id');
});

test('AC10: certificate_of returns null when there is no certificate', async () => {
  const a = await admin();
  assert.equal(await certificateOf(a, await user(), null), null);
  assert.equal(await certificateOf(a, randomUUID(), null), null);
  assert.equal(await certificateOf(a, null, newCode()), null);
});

test('AC10: certificate_of refuses both or neither argument and a non-canonical code', async () => {
  const a = await admin();
  const learner = await user();
  const { code } = await certificate(learner);
  await fails(certificateOf(a, learner, code), 'invalid');
  await fails(certificateOf(a, null, null), 'invalid');
  for (const bad of [
    display(code),
    code.toUpperCase(),
    code.slice(0, 31),
    `${code}0`,
    `${code.slice(0, 31)}u`,
    '',
    ` ${code}`,
  ])
    await fails(certificateOf(a, null, bad), 'invalid');
});

// --- AC11: revoke_certificate -------------------------------------------------------------------

test('AC11: revoke_certificate revokes an active certificate with one audit row; a repeat is unchanged', async () => {
  const a = await admin();
  const b = await admin();
  const learner = await user();
  const { id, code } = await certificate(learner);
  const [result] = await revoke(a, learner, 'Plagiarised final project');
  assert.equal(result.outcome, 'revoked');
  assert.ok(Date.now() - time(result.occurred_at) < 60_000);
  const row = await certificateRow(learner);
  assert.equal(row.status, 'revoked');
  assert.equal(time(row.revoked_at), time(result.revoked_at));
  const events = await audit(learner);
  assert.equal(events.length, 1);
  const [event] = events;
  assert.equal(event.action, 'certificate.revoke');
  assert.equal(event.actor_id, a);
  assert.equal(event.operator_name, null);
  assert.equal(event.target_user_id, learner);
  assert.equal(event.certificate_id, id);
  assert.equal(event.reason, 'Plagiarised final project');
  assert.equal(event.role, null);
  assert.equal(event.xp_ledger_id, null);
  assert.equal(event.xp_delta, null);
  assert.equal(event.rubric_version, null);
  assert.equal(time(event.occurred_at), time(result.occurred_at));
  for (const actor of [a, b]) {
    const [again] = await revoke(actor, learner, 'Second attempt');
    assert.equal(again.outcome, 'unchanged');
    assert.equal(again.occurred_at, null);
    assert.equal(time(again.revoked_at), time(row.revoked_at));
  }
  assert.equal((await audit(learner)).length, 1);
  const view = await certificateOf(a, null, code);
  assert.equal(view?.status, 'revoked');
  assert.equal(time(view?.revokedAt), time(row.revoked_at));
});

test('AC11: after a revocation verify says revoked with the date and issue never creates another certificate', async () => {
  const a = await admin();
  const learner = await user();
  const { code } = await certificate(learner);
  await revoke(a, learner);
  const [verified] = (
    await api('select * from certificates_private.verify($1)', [code])
  ).rows;
  assert.equal(verified.status, 'revoked');
  assert.equal(verified.printed_name, null);
  assert.ok(verified.revoked_at, 'revocation date');
  const issued = (
    await api('select * from certificates_private.issue($1, $2, $3)', [
      learner,
      newCode(),
      'Another Name',
    ])
  ).rows;
  assert.equal(issued.length, 1);
  assert.equal(issued[0].created, false);
  assert.equal(issued[0].status, 'revoked');
  assert.equal(issued[0].verification_code, code);
  assert.equal(
    (
      await q(
        'select count(*)::int n from public.certificates where user_id = $1',
        [learner],
      )
    ).rows[0].n,
    1,
  );
});

test("AC11: no certificate is admin_not_found, the admin's own is admin_self_change, a bad reason is admin_invalid; nothing changes", async () => {
  const a = await admin();
  await certificate(a);
  const learner = await user();
  await certificate(learner);
  // The admin's own role.grant row (the fixture) is already there.
  const granted = (await audit(a)).length;
  await fails(revoke(a, await user()), 'not_found');
  await fails(revoke(a, randomUUID()), 'not_found');
  await fails(revoke(a, a), 'self_change');
  await fails(revoke(a, a, 'ab'), 'invalid');
  for (const [name, why] of invalidReasons)
    await fails(revoke(a, learner, why), 'invalid').catch((error) => {
      throw new Error(`${name}: ${String(error)}`);
    });
  assert.equal((await certificateRow(a)).status, 'active');
  assert.equal((await certificateRow(learner)).status, 'active');
  assert.equal(
    (await audit(a)).length + (await audit(learner)).length,
    granted,
  );
});

// --- AC12: concurrent revocations ------------------------------------------------------------------

test('AC12: two concurrent revocations give one revoked, one unchanged and one audit row', async () => {
  const a = await admin();
  const b = await admin();
  const learner = await user();
  await certificate(learner);
  await database.client.exec('set session authorization elzero_api');
  let outcomes: string[];
  try {
    const call = (actor: string) =>
      q(`select outcome from ${S}.revoke_certificate($1, $2, $3)`, [
        actor,
        learner,
        reason,
      ]);
    const results = await Promise.all([call(a), call(b)]);
    outcomes = results.map((r) => String(r.rows[0].outcome));
  } finally {
    await database.client.exec('set session authorization postgres');
  }
  assert.deepEqual(outcomes.sort(), ['revoked', 'unchanged']);
  assert.equal((await audit(learner)).length, 1);
  assert.equal((await certificateRow(learner)).status, 'revoked');
});

// --- AC13: operator_revoke_certificate ------------------------------------------------------------

test('AC13: operator_revoke_certificate revokes on the owner connection with an operator audit row; a repeat is false', async () => {
  const learner = await user();
  const { id, code } = await certificate(learner);
  assert.equal(
    await operatorRevoke(code, 'Fraud confirmed by the owner'),
    true,
  );
  const row = await certificateRow(learner);
  assert.equal(row.status, 'revoked');
  assert.ok(row.revoked_at);
  const events = await audit(learner);
  assert.equal(events.length, 1);
  const [event] = events;
  assert.equal(event.action, 'certificate.revoke');
  assert.equal(event.actor_id, null);
  assert.equal(event.operator_name, 'postgres', 'session_user');
  assert.equal(event.target_user_id, learner);
  assert.equal(event.certificate_id, id);
  assert.equal(event.reason, 'Fraud confirmed by the owner');
  assert.equal(await operatorRevoke(code, 'Fraud confirmed again'), false);
  assert.equal((await audit(learner)).length, 1);
});

test('AC13: operator_revoke_certificate needs a canonical known code and a valid reason', async () => {
  const learner = await user();
  const { code } = await certificate(learner);
  await fails(operatorRevoke(newCode(), 'Fraud confirmed'), 'not_found');
  for (const bad of [display(code), code.toUpperCase(), code.slice(1), null])
    await fails(operatorRevoke(bad, 'Fraud confirmed'), 'invalid');
  for (const [, why] of invalidReasons)
    await fails(operatorRevoke(code, why), 'invalid');
  assert.equal((await certificateRow(learner)).status, 'active');
  assert.equal((await audit(learner)).length, 0);
});

test('AC13: operator_revoke_certificate is refused as elzero_api', async () => {
  const learner = await user();
  const { code } = await certificate(learner);
  await assert.rejects(
    api(`select ${S}.operator_revoke_certificate($1, $2)`, [
      code,
      'Fraud confirmed',
    ]),
    /permission denied|admin_invalid/,
  );
  assert.equal((await certificateRow(learner)).status, 'active');
  assert.equal((await audit(learner)).length, 0);
});

// --- AC14, AC15: rubrics (own database: approval changes every new claim) ------------------------

let rubricDb: Db;
after(() => rubricDb?.close());
const rq = (text: string, params: unknown[] = []) =>
  query(rubricDb, text, params);
let rubricFixture: { version: string; stage: string };
async function draft(version: number, criteria: [string, number][]) {
  const id = (
    await rq(
      `insert into public.review_rubric_versions (version, status) values ($1, 'draft') returning id`,
      [version],
    )
  ).rows[0].id;
  let position = 0;
  for (const [key, points] of criteria)
    await rq(
      `insert into public.review_rubric_criteria (rubric_version_id, key, max_points, position)
       values ($1, $2, $3, $4)`,
      [id, key, points, ++position],
    );
  return id as string;
}
const hundred: [string, number][] = [
  ['correctness', 50],
  ['accessibility', 30],
  ['code_quality', 20],
];
const approve = async (version: number | null, why?: string | null) =>
  (
    await rq(
      why === undefined
        ? 'select manual_review_private.approve_rubric($1) r'
        : 'select manual_review_private.approve_rubric($1, $2) r',
      why === undefined ? [version] : [version, why],
    )
  ).rows[0].r as boolean;
const statusOf = async (version: number) =>
  (
    await rq(
      'select status from public.review_rubric_versions where version = $1',
      [version],
    )
  ).rows[0]?.status;
const rubricEvents = async (version?: number) =>
  (
    await rq(
      `select action, actor_id, operator_name, target_user_id, role, reason,
              xp_ledger_id, xp_delta, certificate_id, rubric_version
         from ${S}.audit_events where action = 'rubric.approve'
          and ($1::int is null or rubric_version = $1) order by seq`,
      [version ?? null],
    )
  ).rows;

test('AC14: approve_rubric approves a draft totalling 100 with a rubric.approve audit row and the reason', async () => {
  rubricDb = await createTestDatabase();
  rubricFixture = await setUp(rubricDb);
  await draft(2, hundred);
  assert.equal(await approve(2, 'Second rubric for the spring term'), true);
  assert.equal(await statusOf(2), 'approved');
  assert.deepEqual(await rubricEvents(2), [
    {
      action: 'rubric.approve',
      actor_id: null,
      operator_name: 'postgres',
      target_user_id: null,
      role: null,
      reason: 'Second rubric for the spring term',
      xp_ledger_id: null,
      xp_delta: null,
      certificate_id: null,
      rubric_version: 2,
    },
  ]);
});

test('AC14: the one-argument call and a null reason still approve, with an audit row without reason', async () => {
  assert.ok(rubricDb, 'rubric database');
  await draft(3, hundred);
  assert.equal(await approve(3), true);
  await draft(4, [['correctness', 100]]);
  assert.equal(await approve(4, null), true);
  for (const version of [3, 4]) {
    assert.equal(await statusOf(version), 'approved');
    const events = await rubricEvents(version);
    assert.equal(events.length, 1, `v${version}`);
    assert.equal(events[0].reason, null);
    assert.equal(events[0].operator_name, 'postgres');
  }
});

test('AC14: approve_rubric refuses no criteria, a total other than 100, an approved or unknown version and a bad reason, changing nothing', async () => {
  assert.ok(rubricDb, 'rubric database');
  const before = (await rubricEvents()).length;
  await draft(5, []);
  await draft(6, [
    ['correctness', 40],
    ['code_quality', 50],
  ]);
  await draft(7, [
    ['correctness', 60],
    ['code_quality', 50],
  ]);
  await draft(8, hundred);
  const total = /review_invalid: rubric total must be 100/;
  await assert.rejects(approve(5, 'No criteria yet'), total);
  await assert.rejects(approve(6, 'Ninety points only'), total);
  await assert.rejects(approve(7), total);
  await assert.rejects(approve(1, 'Approve again'), /review_not_found/);
  await assert.rejects(approve(2), /review_not_found/);
  await assert.rejects(approve(999, 'Missing version'), /review_not_found/);
  await assert.rejects(approve(null, 'No version'), /review_invalid/);
  for (const [, why] of invalidReasons.filter(([name]) => name !== 'null'))
    await assert.rejects(approve(8, why), /review_invalid/, String(why));
  // The reason is checked before the version is looked up.
  await assert.rejects(approve(1, 'ab'), /review_invalid/);
  for (const version of [5, 6, 7, 8])
    assert.equal(await statusOf(version), 'draft', `v${version}`);
  assert.equal((await rubricEvents()).length, before);
});

test('AC14: approve_rubric is refused for every client role', async () => {
  assert.ok(rubricDb, 'rubric database');
  for (const role of ['anon', 'authenticated', 'service_role', 'elzero_api']) {
    await rubricDb.client.exec(`set session authorization ${role}`);
    try {
      await assert.rejects(
        rq(`select manual_review_private.approve_rubric(8, 'Approve as API')`),
        /permission denied|review_invalid/,
        role,
      );
    } finally {
      await rubricDb.client.exec('set session authorization postgres');
    }
  }
  assert.equal(await statusOf(8), 'draft');
});

test('AC14: a review claimed before an approval keeps its pinned version; a new claim pins the new one', async () => {
  assert.ok(rubricDb, 'rubric database');
  const reviewer = await user(rubricDb);
  await operator(reviewer, 'reviewer', true, rubricDb);
  const openReview = async () => {
    const learner = await user(rubricDb);
    const key = `task.${++itemSeq}`;
    const item = (
      await rq(
        `insert into public.content_items
         (stage_version_id, content_version_id, item_key, kind, position, title_en)
         values ($1, $2, $3, 'assignment', $4, $3) returning id`,
        [rubricFixture.stage, rubricFixture.version, key, itemSeq],
      )
    ).rows[0].id;
    const submission = (
      await rq(
        `insert into public.assignment_submissions
         (user_id, content_version_id, content_item_id, stage_version_id, status,
          evidence_source, verification_status, github_url)
         values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
          'https://github.com/owner/repo') returning id`,
        [learner, rubricFixture.version, item, rubricFixture.stage],
      )
    ).rows[0].id;
    return (
      await api(
        `select (manual_review_private.open_review($1, 'project_submission')) ->> 'id' id`,
        [submission],
        rubricDb,
      )
    ).rows[0].id as string;
  };
  const pinned = async (review: string) =>
    (
      await rq(
        `select v.version from public.manual_reviews r
           join public.review_rubric_versions v on v.id = r.rubric_version_id
          where r.id = $1`,
        [review],
      )
    ).rows[0]?.version;
  const claim = (review: string) =>
    api(
      'select manual_review_private.claim_review($1, $2, null)',
      [reviewer, review],
      rubricDb,
    );
  const newest = (
    await rq(
      `select max(version) v from public.review_rubric_versions where status = 'approved'`,
    )
  ).rows[0].v as number;
  const early = await openReview();
  await claim(early);
  assert.equal(await pinned(early), newest);
  await draft(20, hundred);
  assert.equal(await approve(20, 'Rubric for the 2027 cohort'), true);
  const late = await openReview();
  await claim(late);
  assert.equal(await pinned(late), 20, 'a new claim pins the new version');
  assert.equal(
    await pinned(early),
    newest,
    'an earlier claim keeps its version',
  );
});

test('AC15: rubric_versions lists every version newest first with criteria, total and approval, never the operator login', async () => {
  assert.ok(rubricDb, 'rubric database');
  const a = await admin(rubricDb);
  const versions = await rubricsOf(a, rubricDb);
  assert.ok(Array.isArray(versions), 'a list');
  const numbers = versions.map((v) => v.version as number);
  assert.deepEqual(
    numbers,
    [...numbers].sort((x, y) => y - x),
    'newest first',
  );
  for (const v of [1, 2, 3, 4, 5, 6, 7, 8, 20])
    assert.ok(numbers.includes(v), `v${v} listed`);
  for (const v of versions)
    assert.deepEqual(Object.keys(v).sort(), [
      'approval',
      'createdAt',
      'criteria',
      'status',
      'total',
      'version',
    ]);
  const at = (n: number) => versions.find((v) => v.version === n)!;
  const v1 = at(1);
  assert.equal(v1.status, 'approved');
  assert.equal(v1.approval, null, 'approved by 0017 without a record');
  assert.equal(v1.total, 100);
  assert.deepEqual(v1.criteria, [
    { key: 'correctness', maxPoints: 40, position: 1 },
    { key: 'structure_semantics', maxPoints: 25, position: 2 },
    { key: 'styling_responsive', maxPoints: 20, position: 3 },
    { key: 'code_quality', maxPoints: 15, position: 4 },
  ]);
  assert.ok(!Number.isNaN(time(v1.createdAt)));
  const v2 = at(2);
  assert.equal(v2.status, 'approved');
  const approval = v2.approval as Row;
  assert.deepEqual(Object.keys(approval).sort(), [
    'by',
    'occurredAt',
    'reason',
  ]);
  assert.equal(approval.by, 'operator');
  assert.equal(approval.reason, 'Second rubric for the spring term');
  assert.ok(Date.now() - time(approval.occurredAt) < 600_000);
  const v3 = at(3).approval as Row;
  assert.equal(v3?.by, 'operator');
  assert.equal(v3?.reason, null);
  for (const [n, total] of [
    [5, 0],
    [6, 90],
    [7, 110],
    [8, 100],
  ]) {
    assert.equal(at(n).status, 'draft', `v${n}`);
    assert.equal(at(n).total, total, `v${n} total`);
    assert.equal(at(n).approval, null, `v${n} approval`);
  }
  assert.deepEqual(at(5).criteria, []);
  assert.doesNotMatch(
    JSON.stringify(versions),
    /postgres|operator_name|operatorName/,
  );
  await fails(rubricsOf(await user(rubricDb), rubricDb), 'forbidden');
});

// --- AC16: audit_feed ----------------------------------------------------------------------------------

type FeedRow = Record<string, unknown> & {
  src: number;
  id: string | number;
  occurred_at: Date | string;
  action: string;
};

// #115: from 0030 the cursor id argument and the returned id are uuid.
test('AC16: audit_feed keeps its arguments and adds xp_ledger_id, xp_delta and rubric_version as the last columns', async () => {
  const { rows } = await q(
    `select pg_get_function_result(
       to_regprocedure('admin_private.audit_feed(uuid, timestamptz, integer, uuid, integer)')) r`,
  );
  assert.match(
    String(rows[0].r ?? ''),
    /^TABLE\(src integer, id uuid, occurred_at timestamp with time zone, action text, actor_id uuid, by_operator boolean, target_user_id uuid, role text, content_version_id uuid, reason text, review_id uuid, xp_ledger_id uuid, xp_delta integer, rubric_version integer\)$/,
  );
});

test('AC16: audit_feed returns the three new actions with their columns, never the certificate id or the operator name; the store maps them', async () => {
  const d = await createTestDatabase();
  try {
    const fixture = await setUp(d);
    const a = await admin(d);
    const learner = await user(d);
    const other = await user(d);
    const row = await award(learner, 'project_accepted', 60, null, d);
    const { id: certId } = await certificate(learner, d, fixture.version);
    const { code: otherCode, id: otherCertId } = await certificate(
      other,
      d,
      fixture.version,
    );
    await reverse(a, learner, row, 'Project was copied', d);
    await revoke(a, learner, 'Plagiarised final project', d);
    await operatorRevoke(otherCode, 'Fraud confirmed by the owner', d);
    await query(
      d,
      `insert into public.review_rubric_versions (version, status) values (2, 'draft')`,
    );
    await query(
      d,
      `insert into public.review_rubric_criteria (rubric_version_id, key, max_points, position)
       select id, 'correctness', 100, 1 from public.review_rubric_versions where version = 2`,
    );
    await query(
      d,
      `select manual_review_private.approve_rubric(2, 'Second rubric')`,
    );
    const rows = (
      await api(
        `select * from ${S}.audit_feed($1, null, null, null, 100)`,
        [a],
        d,
      )
    ).rows as FeedRow[];
    const one = (action: string, target: string | null) => {
      const hit = rows.filter(
        (r) => r.action === action && r.target_user_id === target,
      );
      assert.equal(hit.length, 1, `${action} ${target}`);
      return hit[0];
    };
    for (const r of rows) {
      assert.ok(
        !Object.keys(r).includes('certificate_id'),
        'no certificate_id column',
      );
      assert.ok(!Object.keys(r).includes('operator_name'), 'no operator name');
    }
    const text = JSON.stringify(rows);
    assert.ok(
      !text.includes(certId) && !text.includes(otherCertId),
      'no certificate id',
    );
    assert.ok(!text.includes('postgres'), 'no operator login');
    const xp = one('xp.reverse', learner);
    assert.equal(xp.src, 3);
    assert.equal(xp.actor_id, a);
    assert.equal(xp.by_operator, false);
    assert.equal(xp.xp_ledger_id, row);
    assert.equal(xp.xp_delta, -60);
    assert.equal(xp.rubric_version, null);
    assert.equal(xp.reason, 'Project was copied');
    const cert = one('certificate.revoke', learner);
    assert.equal(cert.actor_id, a);
    assert.equal(cert.reason, 'Plagiarised final project');
    assert.equal(cert.xp_ledger_id, null);
    assert.equal(cert.xp_delta, null);
    const owner = one('certificate.revoke', other);
    assert.equal(owner.by_operator, true);
    assert.equal(owner.actor_id, null);
    assert.equal(owner.reason, 'Fraud confirmed by the owner');
    const rubric = one('rubric.approve', null);
    assert.equal(rubric.by_operator, true);
    assert.equal(rubric.actor_id, null);
    assert.equal(rubric.rubric_version, 2);
    assert.equal(rubric.reason, 'Second rubric');
    const grant = rows.find((r) => r.action === 'role.grant')!;
    assert.equal(grant.xp_ledger_id, null);
    assert.equal(grant.xp_delta, null);
    assert.equal(grant.rubric_version, null);

    // The 37a store maps the new actions and fields in the shared shape.
    const create = (databasePackage as Record<string, unknown>)
      .createAdminRoleStore as (db: unknown) => {
      auditFeed(
        actor: string,
        cursor: string | null,
        size: number,
      ): Promise<{ events: Row[]; nextCursor: string | null }>;
    };
    const { events } = await asApi(
      () => create(d.db).auditFeed(a, null, 100),
      d,
    );
    for (const event of events)
      assert.equal(
        auditEventSchema.safeParse(event).success,
        true,
        JSON.stringify(event),
      );
    const mapped = (action: string) =>
      events.filter((e) => e.action === action);
    const [xpEvent] = mapped('xp.reverse');
    assert.equal(xpEvent?.xpLedgerId, row);
    assert.equal(xpEvent?.xpDelta, -60);
    assert.equal(xpEvent?.rubricVersion, null);
    assert.equal(xpEvent?.targetUserId, learner);
    assert.deepEqual(xpEvent?.actor, { kind: 'user', userId: a });
    const [rubricEvent] = mapped('rubric.approve');
    assert.equal(rubricEvent?.rubricVersion, 2);
    assert.deepEqual(rubricEvent?.actor, { kind: 'operator' });
    assert.equal(rubricEvent?.xpLedgerId, null);
    assert.equal(mapped('certificate.revoke').length, 2);
    assert.ok(!JSON.stringify(events).includes(certId), 'no certificate id');
  } finally {
    await d.close();
  }
});

test('AC16: paging stays gap-free with all four sources interleaved, the new actions included', async () => {
  const d = await createTestDatabase();
  try {
    const fixture = await setUp(d);
    const dq = (text: string, params: unknown[] = []) => query(d, text, params);
    const a = await admin(d);
    const learner = await user(d);
    const t = (seconds: number) =>
      new Date(Date.UTC(2030, 0, 1, 0, 0, seconds)).toISOString();
    const item = (
      await dq(
        `insert into public.content_items
         (stage_version_id, content_version_id, item_key, kind, position, title_en)
         values ($1, $2, 'task.feed', 'assignment', 1, 'task') returning id`,
        [fixture.stage, fixture.version],
      )
    ).rows[0].id;
    const submission = (
      await dq(
        `insert into public.assignment_submissions
         (user_id, content_version_id, content_item_id, stage_version_id, status,
          evidence_source, verification_status, github_url)
         values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
          'https://github.com/owner/repo') returning id`,
        [learner, fixture.version, item, fixture.stage],
      )
    ).rows[0].id;
    const review = (
      await dq(
        `insert into public.manual_reviews (user_id, submission_id, reason, due_at)
         values ($1, $2, 'project_submission', now()) returning id`,
        [learner, submission],
      )
    ).rows[0].id;
    const writers: Record<number, (s: number) => Promise<unknown>> = {
      4: (s) =>
        dq(
          `insert into public.manual_review_audit (review_id, actor, action, from_state, to_state, at)
           values ($1, null, 'created', null, 'review_needed', $2)`,
          [review, t(s)],
        ),
      3: (s) =>
        [
          () =>
            dq(
              `insert into ${S}.audit_events (action, actor_id, target_user_id, reason, xp_ledger_id, xp_delta, occurred_at)
               values ('xp.reverse', $1, $2, 'Copied project', $3, -60, $4)`,
              [a, learner, randomUUID(), t(s)],
            ),
          () =>
            dq(
              `insert into ${S}.audit_events (action, actor_id, target_user_id, reason, certificate_id, occurred_at)
               values ('certificate.revoke', $1, $2, 'Plagiarism', $3, $4)`,
              [a, learner, randomUUID(), t(s)],
            ),
          () =>
            dq(
              `insert into ${S}.audit_events (action, operator_name, rubric_version, occurred_at)
               values ('rubric.approve', 'eslam_owner', 3, $1)`,
              [t(s)],
            ),
        ][s % 3](),
      2: (s) =>
        dq(
          `insert into content_admin.audit (action, operator_name, target_user_id, target_role, occurred_at)
           values ('grant', 'eslam_owner', $1, 'editor', $2)`,
          [learner, t(s)],
        ),
      1: (s) =>
        dq(
          `insert into manual_review_private.reviewer_audit (action, operator_name, target_user_id, at)
           values ('grant', 'eslam_owner', $1, $2)`,
          [learner, t(s)],
        ),
    };
    // Every source at several seconds, some seconds shared by all four.
    for (let s = 1; s <= 12; s++)
      for (const src of [4, 3, 2, 1])
        if (s % 4 === 0 || (s + src) % 2 === 0) await writers[src](s);
    // Three events of one source in the same second.
    for (let n = 0; n < 3; n++) await writers[3](7);
    const page = async (
      cursor: [string, number, string] | null,
      size: number,
    ) =>
      (
        await api(
          `select * from ${S}.audit_feed($1, $2, $3, $4, $5)`,
          [
            a,
            // #115 round 2: a cursor must name a real event (its seq is
            // looked up), so the first page starts with no cursor.
            cursor?.[0] ?? null,
            cursor?.[1] ?? null,
            cursor?.[2] ?? null,
            size,
          ],
          d,
        )
      ).rows as FeedRow[];
    const inWindow = (r: FeedRow) =>
      new Date(r.occurred_at).getUTCFullYear() === 2030;
    const all = (await page(null, 100)).filter(inWindow);
    assert.ok(all.length > 20, 'enough events');
    assert.deepEqual(
      [...new Set(all.map((r) => r.src))].sort(),
      [1, 2, 3, 4],
      'all four sources',
    );
    for (const action of ['xp.reverse', 'certificate.revoke', 'rubric.approve'])
      assert.ok(
        all.some((r) => r.action === action),
        action,
      );
    const paged: FeedRow[] = [];
    let cursor: [string, number, string] | null = null;
    for (let guard = 0; guard < 100; guard++) {
      const rows: FeedRow[] = (await page(cursor, 2)).filter(inWindow);
      if (rows.length === 0) break;
      paged.push(...rows);
      const last: FeedRow = rows.at(-1)!;
      cursor = [
        new Date(last.occurred_at).toISOString(),
        Number(last.src),
        String(last.id),
      ];
      if (rows.length < 2) break;
    }
    const key = (r: FeedRow) => `${r.src}-${r.id}`;
    assert.deepEqual(paged.map(key), all.map(key), 'no gap and no repeat');
  } finally {
    await d.close();
  }
});

// --- AC8: ChallengeStore.reverseAsAdmin (#130 fixtures) ---------------------------------------------------

const seeds = [
  {
    key: 'wk',
    kind: 'weekly',
    version: 3,
    xp: 40,
    target: 2,
    effectiveFrom: '2026-01-01',
  },
  {
    key: 'mo',
    kind: 'monthly',
    version: 1,
    xp: 90,
    target: 3,
    effectiveFrom: '2026-01-01',
  },
] as const;
// Wednesday 2026-12-09 noon UTC: week = Sat 12-05..Sat 12-12, month = December.
const now = new Date('2026-12-09T12:00:00Z');
const wkSource =
  'wk:2026-12-05:2026-12-05T00:00:00.000Z/2026-12-12T00:00:00.000Z';
type Reconciliation = { key: string; sourceId: string; outcome: string };
type AdminReversal = {
  outcome: string;
  occurredAt: Date | string | null;
  xpDelta: number | null;
  challenges: Reconciliation[];
};
type WithReverse = {
  reverseAsAdmin?: (
    adminId: string,
    learnerId: string,
    ledgerId: string,
    reason: string,
  ) => Promise<AdminReversal>;
  evaluateAndAward(u: string, tz: string, at: Date): Promise<unknown>;
};
const challengeStore = (
  db = database.db,
  list: readonly ChallengeSeed[] = seeds,
) => createChallengeStore(db, list) as unknown as WithReverse;
function reverseAsAdmin(store = challengeStore()) {
  assert.equal(
    typeof store.reverseAsAdmin,
    'function',
    'ChallengeStore.reverseAsAdmin',
  );
  return (a: string, u: string, id: string, why = reason) =>
    asApi(() => store.reverseAsAdmin!(a, u, id, why));
}
const run = (u: string) =>
  asApi(() => challengeStore().evaluateAndAward(u, 'UTC', now));
const challengeAwards = async (u: string) =>
  (await ledger(u)).filter(
    (r) => r.event_kind === 'challenge_verified' && r.entry_kind === 'award',
  );
const balance = async (u: string) =>
  (await ledger(u)).reduce((sum, r) => sum + Number(r.xp), 0);
const entry = (list: Reconciliation[], sourceId: string) => {
  const hit = list.find((c) => c.sourceId === sourceId);
  assert.ok(hit, sourceId);
  return hit;
};

test('AC8: reverseAsAdmin reverses the evidence and takes back the weekly award below target in one call, with one audit row', async () => {
  const revert = reverseAsAdmin();
  const a = await admin();
  const u = await user();
  const p1 = await award(u, 'assignment_pass', 20, '2026-12-06T10:00:00Z');
  await award(u, 'assignment_pass', 20, '2026-12-07T10:00:00Z');
  await run(u);
  const [challenge] = await challengeAwards(u);
  assert.ok(challenge, 'weekly award');
  const result = await revert(a, u, p1, 'Copied assignment');
  assert.equal(result.outcome, 'reversed');
  assert.equal(result.xpDelta, -20);
  assert.ok(result.occurredAt && Date.now() - time(result.occurredAt) < 60_000);
  assert.equal(entry(result.challenges, wkSource).outcome, 'reversed');
  const rows = await ledger(u);
  const evidence = rows.filter((r) => r.reverses_id === p1);
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0].reason, 'admin reversal');
  assert.equal(evidence[0].reviewer_id, a);
  const taken = rows.filter((r) => r.reverses_id === challenge.id);
  assert.equal(taken.length, 1);
  assert.equal(taken[0].xp, -40);
  assert.equal(taken[0].reason, `challenge evidence reversed: ${p1}`);
  assert.equal(taken[0].reviewer_id, a);
  assert.equal(await balance(u), 20);
  // One audit row: the admin's reversal of the evidence.
  const events = await audit(u);
  assert.equal(events.length, 1);
  assert.equal(events[0].action, 'xp.reverse');
  assert.equal(events[0].xp_ledger_id, p1);
  assert.equal(events[0].xp_delta, -20);
  assert.equal(events[0].reason, 'Copied assignment');
});

test('AC8: reverseAsAdmin keeps an award still at target', async () => {
  const revert = reverseAsAdmin(challengeStore(database.db, [seeds[0]]));
  const a = await admin();
  const u = await user();
  const p1 = await award(u, 'assignment_pass', 20, '2026-12-06T10:00:00Z');
  await award(u, 'assignment_pass', 20, '2026-12-07T10:00:00Z');
  await award(u, 'project_accepted', 60, '2026-12-08T10:00:00Z');
  await asApi(() =>
    challengeStore(database.db, [seeds[0]]).evaluateAndAward(u, 'UTC', now),
  );
  const result = await revert(a, u, p1);
  assert.equal(result.outcome, 'reversed');
  assert.equal(entry(result.challenges, wkSource).outcome, 'kept');
  assert.equal(
    (await ledger(u)).filter(
      (r) =>
        r.event_kind === 'challenge_verified' && r.entry_kind === 'reversal',
    ).length,
    0,
  );
});

test('AC8: a database refusal leaves no ledger or audit row', async () => {
  const revert = reverseAsAdmin();
  const a = await admin();
  const u = await user();
  const p1 = await award(u, 'assignment_pass', 20, '2026-12-06T10:00:00Z');
  await award(u, 'assignment_pass', 20, '2026-12-07T10:00:00Z');
  await run(u);
  const [challenge] = await challengeAwards(u);
  const own = await award(a, 'assignment_pass', 20, '2026-12-06T10:00:00Z');
  const rows = await ledger(u);
  // The reviewer's role.grant row is written before the count.
  const reviewer = await withRole('reviewer');
  const events = await auditCount();
  for (const [name, call] of [
    ['learner', () => revert(u, u, p1)],
    ['reviewer', () => revert(reviewer, u, p1)],
    ['bad reason', () => revert(a, u, p1, 'ab')],
    ['challenge award', () => revert(a, u, String(challenge.id))],
    ['unknown row', () => revert(a, u, randomUUID())],
    ['own XP', () => revert(a, a, own)],
  ] as [string, () => Promise<unknown>][]) {
    await assert.rejects(
      call(),
      /admin_|forbidden|invalid|not_found|not_reversible|self_change/,
      name,
    );
    assert.deepEqual(await ledger(u), rows, name);
  }
  assert.equal((await ledger(a)).length, 1);
  assert.equal(await auditCount(), events);
});

test('AC8: repair path: evidence reversed outside the admin path; reverseAsAdmin is unchanged, still takes back the award and writes no audit row', async () => {
  const revert = reverseAsAdmin();
  const a = await admin();
  const reviewer = await user();
  const u = await user();
  const p1 = await award(u, 'assignment_pass', 20, '2026-12-06T10:00:00Z');
  await award(u, 'assignment_pass', 20, '2026-12-07T10:00:00Z');
  await run(u);
  const [challenge] = await challengeAwards(u);
  await asApi(() =>
    reverseDirectly(database.db, u, p1, 'grading mistake', reviewer),
  );
  const result = await revert(a, u, p1);
  assert.equal(result.outcome, 'unchanged');
  assert.equal(result.occurredAt, null);
  assert.equal(result.xpDelta, null);
  assert.equal(entry(result.challenges, wkSource).outcome, 'reversed');
  const rows = await ledger(u);
  assert.equal(rows.filter((r) => r.reverses_id === p1).length, 1);
  const taken = rows.filter((r) => r.reverses_id === challenge.id);
  assert.equal(taken.length, 1);
  // reconcile reuses the reviewer of the evidence reversal (#130).
  assert.equal(taken[0].reviewer_id, reviewer);
  assert.equal((await audit(u)).length, 0);
});

// Records the transaction configs and every bound parameter sent through
// tx.execute, as in challenges.test.ts.
function spyOn(db: typeof database.db) {
  const configs: unknown[] = [];
  const params: unknown[] = [];
  const dialect = new PgDialect();
  const spy = new Proxy(db, {
    get(target, prop, receiver) {
      if (prop !== 'transaction') return Reflect.get(target, prop, receiver);
      return (fn: (tx: unknown) => Promise<unknown>, config?: unknown) => {
        configs.push(config);
        return target.transaction(
          (tx) =>
            fn(
              new Proxy(tx, {
                get(t, p, r) {
                  if (p !== 'execute') return Reflect.get(t, p, r);
                  return (query: SQL) => {
                    params.push(...dialect.sqlToQuery(query).params);
                    return t.execute(query);
                  };
                },
              }),
            ),
          config as Parameters<typeof target.transaction>[1],
        );
      };
    },
  }) as typeof db;
  return { spy, configs, params };
}

test('AC8: reverseAsAdmin is read committed and takes the challenge locks first, on the lowercased learner id', async () => {
  const a = await admin();
  const u = await user();
  const p1 = await award(u, 'assignment_pass', 20, '2026-12-06T10:00:00Z');
  await award(u, 'assignment_pass', 20, '2026-12-07T10:00:00Z');
  await run(u);
  const { spy, configs, params } = spyOn(database.db);
  const result = await reverseAsAdmin(challengeStore(spy))(
    a,
    u.toUpperCase(),
    p1,
  );
  assert.equal(result.outcome, 'reversed');
  assert.deepEqual(configs, [{ isolationLevel: 'read committed' }]);
  const locks = [`challenge_award:${u}:mo`, `challenge_award:${u}:wk`];
  const lockParams = params.filter(
    (p) => typeof p === 'string' && p.startsWith('challenge_award:'),
  );
  assert.deepEqual(lockParams, locks);
});

// --- Store: createAdminActionStore ---------------------------------------------------------------------

type Store = {
  xpLedger(actor: string, learner: string): Promise<LedgerView>;
  reverseXp(
    actor: string,
    input: { userId: string; ledgerId: string; reason: string },
  ): Promise<AdminReversal>;
  certificate(
    actor: string,
    input: { userId: string } | { code: string },
  ): Promise<Row | null>;
  revokeCertificate(
    actor: string,
    input: { userId: string; reason: string },
  ): Promise<{
    outcome: string;
    occurredAt: Date | string | null;
    revokedAt: Date | string;
  }>;
  rubrics(actor: string): Promise<Row[]>;
};
function store(list: readonly ChallengeSeed[] = seeds): Store {
  const create = (databasePackage as Record<string, unknown>)
    .createAdminActionStore;
  assert.equal(typeof create, 'function', 'createAdminActionStore exported');
  return (create as (db: unknown, challenges: unknown) => Store)(
    database.db,
    createChallengeStore(database.db, list),
  );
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

test('store: xpLedger returns balance, rows and more', async () => {
  const s = store();
  const a = await admin();
  const u = await user();
  const id = await award(u, 'project_accepted', 60, '2026-10-01T10:00:00Z');
  const view = await asApi(() => s.xpLedger(a, u));
  assert.equal(view.balance, 60);
  assert.equal(view.more, false);
  assert.equal(view.rows.length, 1);
  const [row] = view.rows;
  assert.equal(row.id, id);
  assert.equal(row.entryKind, 'award');
  assert.equal(row.eventKind, 'project_accepted');
  assert.equal(row.xp, 60);
  assert.equal(row.awardVersion, 1);
  assert.equal(row.reversible, true);
  assert.equal(row.reversedAt, null);
  assert.equal(row.reversesId, null);
  assert.equal(time(row.createdAt), time('2026-10-01T10:00:00Z'));
  await storeFails(
    asApi(() => s.xpLedger(a, randomUUID())),
    'target_not_found',
  );
});

test('store: reverseXp delegates to reverseAsAdmin and maps outcomes', async () => {
  const s = store();
  const a = await admin();
  const u = await user();
  const p1 = await award(u, 'assignment_pass', 20, '2026-12-06T10:00:00Z');
  await award(u, 'assignment_pass', 20, '2026-12-07T10:00:00Z');
  await run(u);
  const first = await asApi(() =>
    s.reverseXp(a, { userId: u, ledgerId: p1, reason: 'Copied assignment' }),
  );
  assert.equal(first.outcome, 'reversed');
  assert.equal(first.xpDelta, -20);
  assert.ok(first.occurredAt && !Number.isNaN(time(first.occurredAt)));
  assert.equal(
    first.challenges.filter((c) => c.outcome === 'reversed').length,
    1,
  );
  const again = await asApi(() =>
    s.reverseXp(a, { userId: u, ledgerId: p1, reason: 'Copied assignment' }),
  );
  assert.equal(again.outcome, 'unchanged');
  assert.equal(again.occurredAt, null);
  assert.equal(again.xpDelta, null);
  assert.equal((await audit(u)).length, 1);
});

test('store: certificate by user id or code, null when none; revokeCertificate maps outcomes', async () => {
  const s = store();
  const a = await admin();
  const u = await user();
  const { code } = await certificate(u);
  const byUser = await asApi(() => s.certificate(a, { userId: u }));
  assert.ok(byUser);
  assert.equal(byUser.userId, u);
  assert.equal(byUser.verificationCode, code);
  assert.equal(byUser.status, 'active');
  assert.equal(byUser.contentVersionId, versionId);
  assert.ok(!('id' in byUser), 'no row id');
  const byCode = await asApi(() => s.certificate(a, { code }));
  assert.equal(byCode?.userId, u);
  const nobody = await user();
  assert.equal(await asApi(() => s.certificate(a, { userId: nobody })), null);
  assert.equal(await asApi(() => s.certificate(a, { code: newCode() })), null);
  const revoked = await asApi(() =>
    s.revokeCertificate(a, { userId: u, reason: 'Plagiarised final project' }),
  );
  assert.equal(revoked.outcome, 'revoked');
  assert.ok(revoked.occurredAt && !Number.isNaN(time(revoked.occurredAt)));
  assert.ok(!Number.isNaN(time(revoked.revokedAt)));
  const again = await asApi(() =>
    s.revokeCertificate(a, { userId: u, reason: 'Plagiarised final project' }),
  );
  assert.equal(again.outcome, 'unchanged');
  assert.equal(again.occurredAt, null);
  assert.equal(time(again.revokedAt), time(revoked.revokedAt));
});

test('store: rubrics lists the versions', async () => {
  const s = store();
  const a = await admin();
  const versions = await asApi(() => s.rubrics(a));
  assert.ok(Array.isArray(versions));
  const v1 = versions.find((v) => v.version === 1);
  assert.ok(v1, 'v1');
  assert.equal(v1.total, 100);
  assert.equal(v1.approval, null);
});

test('store: each admin_* failure maps to its code without details', async () => {
  const s = store();
  const a = await admin();
  const learner = await user();
  const pass = await award(learner);
  const challenge = await award(learner, 'challenge_verified', 25);
  const own = await award(a);
  await certificate(a);
  await certificate(learner);
  const body = (ledgerId: string, userId = learner, why = reason) => ({
    userId,
    ledgerId,
    reason: why,
  });
  await storeFails(
    asApi(() => s.xpLedger(learner, learner)),
    'forbidden',
  );
  await storeFails(
    asApi(() => s.reverseXp(learner, body(pass))),
    'forbidden',
  );
  await storeFails(
    asApi(() => s.reverseXp(a, body(randomUUID()))),
    'not_found',
  );
  await storeFails(
    asApi(() => s.reverseXp(a, body(challenge))),
    'not_reversible',
  );
  await storeFails(
    asApi(() => s.reverseXp(a, body(own, a))),
    'self_change',
  );
  await storeFails(
    asApi(() => s.reverseXp(a, body(pass, learner, 'ab'))),
    'invalid',
  );
  await storeFails(
    asApi(() => s.certificate(learner, { userId: learner })),
    'forbidden',
  );
  const nobody = await user();
  await storeFails(
    asApi(() => s.revokeCertificate(a, { userId: nobody, reason })),
    'not_found',
  );
  await storeFails(
    asApi(() => s.revokeCertificate(a, { userId: a, reason })),
    'self_change',
  );
  await storeFails(
    asApi(() => s.revokeCertificate(a, { userId: learner, reason: 'ab' })),
    'invalid',
  );
  await storeFails(
    asApi(() => s.rubrics(learner)),
    'forbidden',
  );
  assert.equal((await audit(learner)).length, 0);
  assert.equal((await certificateRow(learner)).status, 'active');
});

test('store: ids that are not uuids are refused before SQL', async () => {
  const s = store();
  const a = await admin();
  const u = await user();
  const id = await award(u);
  const calls: (() => Promise<unknown>)[] = [
    () => s.xpLedger('nope', u),
    () => s.xpLedger(a, "x' or 1=1 --"),
    () => s.reverseXp('nope', { userId: u, ledgerId: id, reason }),
    () => s.reverseXp(a, { userId: 'nope', ledgerId: id, reason }),
    () => s.reverseXp(a, { userId: u, ledgerId: 'nope', reason }),
    () => s.certificate('nope', { userId: u }),
    () => s.certificate(a, { userId: 'nope' }),
    () => s.revokeCertificate(a, { userId: 'nope', reason }),
    () => s.revokeCertificate('nope', { userId: u, reason }),
    () => s.rubrics('nope'),
  ];
  for (const call of calls) await assert.rejects(asApi(call));
  assert.equal((await ledger(u)).length, 1);
});
