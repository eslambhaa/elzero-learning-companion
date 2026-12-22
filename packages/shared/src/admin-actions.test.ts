import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shared from './index.js';

// #37 (37c) spec section 5, AC19: the admin action contracts in
// packages/shared/src/admin-actions.ts and the three new audit actions and
// fields in packages/shared/src/admin-roles.ts, all exported from the package
// index. Read through the namespace so a missing export fails each test on
// its own.
// Contract (beyond the spec):
// - adminXpResponseSchema rows are strict and use the xp_ledger_of keys;
//   `level` is positive, `nextLevelAt` positive or null (as rewards).
// - adminCertificateQuerySchema parses to { userId } or { code } with the
//   code in canonical form; a code that does not normalize is rejected.
// - The revocation response schema is certificateRevocationResponseSchema.
// - Every response schema is strict and times are ISO date-times.
type Schema = {
  safeParse(value: unknown): { success: boolean; data?: unknown };
};
const api = shared as unknown as Record<string, unknown>;
const schema = (name: string) => {
  const value = api[name] as Schema | undefined;
  assert.ok(value && typeof value.safeParse === 'function', `${name} schema`);
  return value;
};
const ok = (name: string, value: unknown) => {
  const result = schema(name).safeParse(value);
  assert.equal(
    result.success,
    true,
    `${name} accepts ${JSON.stringify(value)}`,
  );
  return result.data;
};
const bad = (name: string, value: unknown, why = JSON.stringify(value)) =>
  assert.equal(schema(name).safeParse(value).success, false, `${name}: ${why}`);

const userId = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const ledgerId = '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
const versionId = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
const when = '2026-12-12T10:15:30.000Z';
const canonical = '0123456789abcdefghjkmnpqrstvwxyz';
const display = '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ';
const reason = 'Grading mistake on the HTML task';

// --- rewards configuration -----------------------------------------------------------

const configView = {
  version: 1,
  xp: { assignment_pass: 20, project_accepted: 60, placement_pass: 30 },
  levels: [0, 50, 120, 220, 350, 520, 740, 1000],
  challenges: [
    {
      key: 'weekly_verified_passes',
      kind: 'weekly',
      version: 1,
      xp: 25,
      target: 2,
      effectiveFrom: '2026-01-01',
    },
  ],
};

test('rewardsConfigViewSchema accepts the config built from rewardsConfig and challengeSeeds', () => {
  ok('rewardsConfigViewSchema', configView);
  const { rewardsConfig, challengeSeeds } = shared;
  ok('rewardsConfigViewSchema', {
    version: rewardsConfig.version,
    xp: {
      assignment_pass: rewardsConfig.xp.assignment_pass,
      project_accepted: rewardsConfig.xp.project_accepted,
      placement_pass: rewardsConfig.xp.placement_pass,
    },
    levels: [...rewardsConfig.levels],
    challenges: challengeSeeds.map((seed) => ({ ...seed })),
  });
});

test('rewardsConfigViewSchema is strict and has no challenge_verified XP', () => {
  bad(
    'rewardsConfigViewSchema',
    { ...configView, xp: { ...configView.xp, challenge_verified: 0 } },
    'challenge_verified in xp',
  );
  bad('rewardsConfigViewSchema', { ...configView, extra: 1 }, 'extra key');
  bad(
    'rewardsConfigViewSchema',
    { ...configView, levels: [0, 50.5] },
    'fractional level',
  );
  bad(
    'rewardsConfigViewSchema',
    {
      ...configView,
      challenges: [{ ...configView.challenges[0], kind: 'daily' }],
    },
    'challenge kind',
  );
  bad(
    'rewardsConfigViewSchema',
    {
      ...configView,
      challenges: [{ ...configView.challenges[0], secret: true }],
    },
    'extra challenge key',
  );
  const { version: _v, ...noVersion } = configView;
  void _v;
  bad('rewardsConfigViewSchema', noVersion, 'missing version');
});

// --- learner XP --------------------------------------------------------------------------

const ledgerRow = {
  id: ledgerId,
  entryKind: 'award',
  eventKind: 'assignment_pass',
  sourceId: 'html.task-1',
  awardVersion: 1,
  xp: 20,
  createdAt: when,
  reversesId: null,
  reversedAt: null,
  reversible: true,
};
const xpResponse = {
  userId,
  balance: 20,
  level: 1,
  nextLevelAt: 50,
  rows: [ledgerRow],
  more: false,
};

test('adminXpQuerySchema takes one uuid userId', () => {
  ok('adminXpQuerySchema', { userId });
  bad('adminXpQuerySchema', {}, 'missing userId');
  bad('adminXpQuerySchema', { userId: 'abc' }, 'not a uuid');
  bad('adminXpQuerySchema', { userId: `${userId} ` }, 'trailing space');
});

test('adminXpResponseSchema accepts balance, level and ledger rows', () => {
  ok('adminXpResponseSchema', xpResponse);
  ok('adminXpResponseSchema', {
    ...xpResponse,
    balance: 0,
    nextLevelAt: null,
    rows: [
      {
        ...ledgerRow,
        id: versionId,
        entryKind: 'reversal',
        xp: -20,
        reversesId: ledgerId,
        reversible: false,
      },
      { ...ledgerRow, reversedAt: when, reversible: false },
      {
        ...ledgerRow,
        id: userId,
        eventKind: 'challenge_verified',
        xp: 25,
        reversible: false,
      },
    ],
    more: true,
  });
});

test('adminXpResponseSchema is strict: no reason or reviewer id on a row', () => {
  bad(
    'adminXpResponseSchema',
    { ...xpResponse, rows: [{ ...ledgerRow, reason: 'admin reversal' }] },
    'reason',
  );
  bad(
    'adminXpResponseSchema',
    { ...xpResponse, rows: [{ ...ledgerRow, reviewerId: userId }] },
    'reviewerId',
  );
  bad('adminXpResponseSchema', { ...xpResponse, email: 'a@b.test' }, 'email');
  bad(
    'adminXpResponseSchema',
    { ...xpResponse, rows: [{ ...ledgerRow, eventKind: 'lesson' }] },
    'event kind',
  );
  bad(
    'adminXpResponseSchema',
    { ...xpResponse, rows: [{ ...ledgerRow, entryKind: 'bonus' }] },
    'entry kind',
  );
  bad(
    'adminXpResponseSchema',
    { ...xpResponse, rows: [{ ...ledgerRow, createdAt: 'today' }] },
    'time',
  );
  bad('adminXpResponseSchema', { ...xpResponse, level: 0 }, 'level 0');
  bad('adminXpResponseSchema', { ...xpResponse, balance: 1.5 }, 'balance');
});

// --- XP reversal -----------------------------------------------------------------------------

test('xpReversalBodySchema takes userId, ledgerId and a reason checked like the role reason', () => {
  const body = ok('xpReversalBodySchema', {
    userId,
    ledgerId,
    reason: `  ${reason}  `,
  }) as { reason: string };
  assert.equal(body.reason, reason, 'trimmed');
  const nfc = ok('xpReversalBodySchema', {
    userId,
    ledgerId,
    reason: 'Cafe\u0301 team',
  }) as { reason: string };
  assert.equal(nfc.reason, 'Caf\u00e9 team', 'NFC');
  for (const [why, value] of [
    ['too short', 'ab'],
    ['too long', 'x'.repeat(501)],
    ['blank', '   '],
    ['line feed', 'Grading\nmistake'],
    ['zero-width space', 'Grading\u200bmistake'],
    ['right-to-left override', 'Grading\u202emistake'],
    ['Arabic letter mark', 'Grading\u061cmistake'],
  ])
    bad('xpReversalBodySchema', { userId, ledgerId, reason: value }, why);
  bad('xpReversalBodySchema', { userId, reason }, 'missing ledgerId');
  bad('xpReversalBodySchema', { ledgerId, reason }, 'missing userId');
  bad('xpReversalBodySchema', { userId, ledgerId: 'x', reason }, 'ledgerId');
  bad(
    'xpReversalBodySchema',
    { userId, ledgerId, reason, xp: 20 },
    'extra key',
  );
});

test('xpReversalResponseSchema: reversed with a negative delta, unchanged with nulls', () => {
  ok('xpReversalResponseSchema', {
    outcome: 'reversed',
    occurredAt: when,
    xpDelta: -20,
    challengesTakenBack: 1,
  });
  ok('xpReversalResponseSchema', {
    outcome: 'unchanged',
    occurredAt: null,
    xpDelta: null,
    challengesTakenBack: 0,
  });
  bad('xpReversalResponseSchema', {
    outcome: 'changed',
    occurredAt: when,
    xpDelta: -20,
    challengesTakenBack: 0,
  });
  bad(
    'xpReversalResponseSchema',
    { outcome: 'reversed', occurredAt: when, xpDelta: -20 },
    'missing challengesTakenBack',
  );
  bad(
    'xpReversalResponseSchema',
    {
      outcome: 'reversed',
      occurredAt: when,
      xpDelta: -20,
      challengesTakenBack: 0,
      reason,
    },
    'reason',
  );
});

// --- certificates ------------------------------------------------------------------------------

test('adminCertificateQuerySchema takes exactly one of userId or code and normalizes the code', () => {
  assert.deepEqual(ok('adminCertificateQuerySchema', { userId }), { userId });
  assert.deepEqual(ok('adminCertificateQuerySchema', { code: canonical }), {
    code: canonical,
  });
  assert.deepEqual(ok('adminCertificateQuerySchema', { code: display }), {
    code: canonical,
  });
  assert.deepEqual(
    ok('adminCertificateQuerySchema', { code: ` ${display.toLowerCase()} ` }),
    { code: canonical },
  );
  bad('adminCertificateQuerySchema', {}, 'neither');
  bad('adminCertificateQuerySchema', { userId, code: canonical }, 'both');
  bad('adminCertificateQuerySchema', { userId: 'abc' }, 'userId uuid');
  bad('adminCertificateQuerySchema', { code: canonical.slice(1) }, 'short');
  bad('adminCertificateQuerySchema', { code: `${canonical}0` }, 'long');
  bad('adminCertificateQuerySchema', { code: 'u'.repeat(32) }, 'letter u');
  bad('adminCertificateQuerySchema', { code: '' }, 'empty');
});

const certificate = {
  userId,
  verificationCode: canonical,
  printedName: 'Eslam Bahaa',
  status: 'active',
  issuedAt: when,
  revokedAt: null,
  contentVersionId: versionId,
};

test('adminCertificateResponseSchema accepts an active and a revoked certificate, never the row id', () => {
  ok('adminCertificateResponseSchema', { certificate });
  ok('adminCertificateResponseSchema', {
    certificate: { ...certificate, status: 'revoked', revokedAt: when },
  });
  bad(
    'adminCertificateResponseSchema',
    { certificate: { ...certificate, id: ledgerId } },
    'row id',
  );
  bad(
    'adminCertificateResponseSchema',
    { certificate: { ...certificate, status: 'expired' } },
    'status',
  );
  bad(
    'adminCertificateResponseSchema',
    { certificate: { ...certificate, verificationCode: display } },
    'display code',
  );
  bad('adminCertificateResponseSchema', { certificate: null }, 'null');
});

test('certificateRevocationBodySchema and its response', () => {
  ok('certificateRevocationBodySchema', { userId, reason });
  bad('certificateRevocationBodySchema', { userId }, 'missing reason');
  bad(
    'certificateRevocationBodySchema',
    { userId, reason: 'Grading\u200bmistake' },
    'hidden character',
  );
  bad(
    'certificateRevocationBodySchema',
    { userId, reason, code: canonical },
    'extra key',
  );
  bad(
    'certificateRevocationBodySchema',
    { code: canonical, reason },
    'by code',
  );
  ok('certificateRevocationResponseSchema', {
    outcome: 'revoked',
    occurredAt: when,
    revokedAt: when,
  });
  ok('certificateRevocationResponseSchema', {
    outcome: 'unchanged',
    occurredAt: null,
    revokedAt: when,
  });
  bad(
    'certificateRevocationResponseSchema',
    { outcome: 'revoked', occurredAt: when, revokedAt: null },
    'revokedAt required',
  );
  bad(
    'certificateRevocationResponseSchema',
    { outcome: 'deleted', occurredAt: when, revokedAt: when },
    'outcome',
  );
});

// --- rubrics -----------------------------------------------------------------------------------------

const rubricVersion = {
  version: 1,
  status: 'approved',
  createdAt: when,
  total: 100,
  criteria: [
    { key: 'correctness', maxPoints: 40, position: 1 },
    { key: 'structure_semantics', maxPoints: 25, position: 2 },
    { key: 'styling_responsive', maxPoints: 20, position: 3 },
    { key: 'code_quality', maxPoints: 15, position: 4 },
  ],
  approval: null,
};

test('rubricVersionsResponseSchema accepts approved and draft versions with or without an approval record', () => {
  ok('rubricVersionsResponseSchema', { versions: [] });
  ok('rubricVersionsResponseSchema', {
    versions: [
      {
        ...rubricVersion,
        version: 2,
        approval: { occurredAt: when, by: 'operator', reason: 'Spring term' },
      },
      {
        ...rubricVersion,
        version: 3,
        approval: { occurredAt: when, by: 'admin', reason: null },
      },
      { ...rubricVersion, version: 4, status: 'draft', total: 90 },
      { ...rubricVersion, version: 5, status: 'draft', total: 0, criteria: [] },
      rubricVersion,
    ],
  });
});

test('rubricVersionsResponseSchema is strict: no operator login on an approval', () => {
  bad('rubricVersionsResponseSchema', {
    versions: [
      {
        ...rubricVersion,
        approval: {
          occurredAt: when,
          by: 'operator',
          reason: null,
          operatorName: 'postgres',
        },
      },
    ],
  });
  bad('rubricVersionsResponseSchema', {
    versions: [
      {
        ...rubricVersion,
        approval: { occurredAt: when, by: 'owner', reason: null },
      },
    ],
  });
  bad('rubricVersionsResponseSchema', {
    versions: [{ ...rubricVersion, status: 'retired' }],
  });
  bad('rubricVersionsResponseSchema', {
    versions: [
      {
        ...rubricVersion,
        criteria: [{ key: 'correctness', maxPoints: 40, position: 1, x: 1 }],
      },
    ],
  });
});

// --- audit feed --------------------------------------------------------------------------------------

const newActions = ['xp.reverse', 'certificate.revoke', 'rubric.approve'];
const baseEvent = {
  // #115: event ids are `${src}-${uuid}`.
  id: '3-5c1e9b62-3f0a-4d8e-9b71-0a6f2c4d8e13',
  occurredAt: when,
  actor: { kind: 'user', userId },
  targetUserId: null,
  role: null,
  contentVersionId: null,
  reason,
  reviewId: null,
  xpLedgerId: null,
  xpDelta: null,
  rubricVersion: null,
};

test('adminAuditActions gains xp.reverse, certificate.revoke and rubric.approve (14 actions)', () => {
  const actions = api.adminAuditActions as readonly string[] | undefined;
  assert.ok(Array.isArray(actions), 'adminAuditActions');
  for (const action of [...newActions, 'role.grant', 'review.claimed'])
    assert.ok(actions.includes(action), action);
  // admin-unpublish adds content.withdraw and content.discard (16 actions).
  for (const action of ['content.withdraw', 'content.discard'])
    assert.ok(actions.includes(action), action);
  assert.equal(actions.length, 16);
});

test('auditEventSchema accepts the three new actions with their fields', () => {
  ok('auditEventSchema', {
    ...baseEvent,
    action: 'xp.reverse',
    targetUserId: versionId,
    xpLedgerId: ledgerId,
    xpDelta: -20,
  });
  ok('auditEventSchema', {
    ...baseEvent,
    action: 'certificate.revoke',
    targetUserId: versionId,
  });
  ok('auditEventSchema', {
    ...baseEvent,
    action: 'certificate.revoke',
    actor: { kind: 'operator' },
    targetUserId: versionId,
  });
  ok('auditEventSchema', {
    ...baseEvent,
    action: 'rubric.approve',
    actor: { kind: 'operator' },
    reason: null,
    rubricVersion: 2,
  });
  ok('auditEventSchema', {
    ...baseEvent,
    id: '4-a7d04e85-12bc-4f39-8e60-b3c9d5f1a2e7',
    action: 'review.claimed',
    reason: null,
    reviewId: ledgerId,
  });
});

test('auditEventSchema: xpLedgerId, xpDelta and rubricVersion are required and typed; never a certificate id', () => {
  ok('auditEventSchema', {
    ...baseEvent,
    action: 'role.grant',
    targetUserId: versionId,
    role: 'editor',
  });
  for (const key of ['xpLedgerId', 'xpDelta', 'rubricVersion']) {
    const event: Record<string, unknown> = {
      ...baseEvent,
      action: 'role.grant',
      targetUserId: versionId,
      role: 'editor',
    };
    delete event[key];
    bad('auditEventSchema', event, `missing ${key}`);
  }
  const event = { ...baseEvent, action: 'xp.reverse', targetUserId: versionId };
  bad('auditEventSchema', { ...event, xpLedgerId: 'l-1' }, 'xpLedgerId uuid');
  bad('auditEventSchema', { ...event, xpDelta: -1.5 }, 'xpDelta integer');
  bad('auditEventSchema', { ...event, rubricVersion: 1.5 }, 'rubricVersion');
  bad('auditEventSchema', { ...event, certificateId: ledgerId }, 'certificate');
  bad('auditEventSchema', { ...event, verificationCode: canonical }, 'code');
  bad(
    'auditEventSchema',
    { ...event, id: '5-5c1e9b62-3f0a-4d8e-9b71-0a6f2c4d8e13' },
    'source 5',
  );
  bad('auditEventSchema', { ...event, action: 'xp.award' }, 'unknown action');
});
