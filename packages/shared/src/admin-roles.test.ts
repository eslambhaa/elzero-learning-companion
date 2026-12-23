import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shared from './index.js';

// #37 (37a) AC5 (contract side) and spec section 5: shared admin role
// contracts in packages/shared/src/admin-roles.ts, exported from the
// package index. Read through the namespace so a missing export fails each
// test on its own.
type Schema = {
  safeParse(value: unknown): { success: boolean; data?: unknown };
  parse(value: unknown): unknown;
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

const roles = ['admin', 'editor', 'publisher', 'reviewer', 'moderator'];
const grantable = ['editor', 'publisher', 'reviewer', 'moderator'];
const userId = '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
const otherId = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
const when = '2026-12-12T10:15:30.000Z';
const allFalse = {
  admin: false,
  editor: false,
  publisher: false,
  reviewer: false,
  moderator: false,
};

// --- roles ------------------------------------------------------------------

test('adminRoleSchema has the five roles; grantableRoleSchema has four, without admin', () => {
  for (const role of roles) ok('adminRoleSchema', role);
  for (const role of ['owner', 'Admin', '', 'superuser'])
    bad('adminRoleSchema', role);
  for (const role of grantable) ok('grantableRoleSchema', role);
  bad('grantableRoleSchema', 'admin');
  bad('grantableRoleSchema', 'owner');
});

// --- AC5: reason ------------------------------------------------------------

test('AC5: adminReasonSchema trims, NFC-normalises and accepts 3-500 code points', () => {
  assert.equal(
    ok('adminReasonSchema', '  Needs editor access  '),
    'Needs editor access',
  );
  assert.equal(ok('adminReasonSchema', 'abc'), 'abc');
  assert.equal(ok('adminReasonSchema', 'x'.repeat(500)), 'x'.repeat(500));
  assert.equal(ok('adminReasonSchema', 'ترقية إلى محرر'), 'ترقية إلى محرر');
  // e + combining acute becomes one precomposed é.
  assert.equal(ok('adminReasonSchema', 'Cafe\u0301 team'), 'Café team');
  // Code points, not UTF-16 units: 500 astral characters fit, 501 do not.
  ok('adminReasonSchema', '\u{1F600}'.repeat(500));
  bad('adminReasonSchema', '\u{1F600}'.repeat(501), '501 astral');
  ok('adminReasonSchema', 'a\u{1F600}b');
  bad('adminReasonSchema', '\u{1F600}\u{1F600}', 'two astral code points');
  // Counted after NFC: e + combining acute is one character.
  bad('adminReasonSchema', 'e\u0301', 'one character after NFC');
});

test('AC5: adminReasonSchema rejects short, long, blank and non-string reasons', () => {
  for (const [why, value] of [
    ['empty', ''],
    ['2 characters', 'ab'],
    ['2 after trim', '   ab   '],
    ['501 characters', 'x'.repeat(501)],
    ['blank', '      '],
    ['null', null],
    ['number', 123],
  ] as const)
    bad('adminReasonSchema', value, why);
});

test('AC5: adminReasonSchema rejects control and format characters, line feed included', () => {
  for (const [why, value] of [
    ['line feed', 'two\nlines'],
    ['carriage return', 'two\rlines'],
    ['tab', 'tab\there'],
    ['bell', 'abc\u0007'],
    ['delete', 'abc\u007fdef'],
    ['C1 control', 'abc\u0085def'],
    ['zero-width space', 'abc\u200bdef'],
    ['zero-width joiner', 'abc\u200ddef'],
    ['right-to-left override', 'abc\u202edef'],
    ['left-to-right isolate', 'abc\u2066def'],
    ['Arabic letter mark', 'abc\u061cdef'],
    ['byte order mark', 'abc\ufeffdef'],
    ['soft hyphen', 'abc\u00addef'],
    ['tag character', 'abc\u{e0041}def'],
    ['line separator', 'abc\u2028def'],
    ['paragraph separator', 'abc\u2029def'],
  ] as const)
    bad('adminReasonSchema', value, why);
  // Unicode whitespace is trimmed and is not a reason on its own.
  bad('adminReasonSchema', '\u00a0\u00a0\u00a0', 'no-break spaces only');
  assert.equal(ok('adminReasonSchema', '\u00a0abc\u3000'), 'abc');
});

// --- /admin/me ---------------------------------------------------------------

test('adminMeResponseSchema is strict with exactly the five booleans', () => {
  ok('adminMeResponseSchema', { roles: allFalse });
  ok('adminMeResponseSchema', { roles: { ...allFalse, admin: true } });
  const { moderator: _m, ...four } = allFalse;
  void _m;
  bad('adminMeResponseSchema', { roles: four }, 'missing moderator');
  bad(
    'adminMeResponseSchema',
    { roles: { ...allFalse, owner: true } },
    'extra role',
  );
  bad(
    'adminMeResponseSchema',
    { roles: { ...allFalse, admin: 'yes' } },
    'string',
  );
  bad('adminMeResponseSchema', { roles: allFalse, userId }, 'extra key');
  bad('adminMeResponseSchema', { roles: allFalse, email: 'a@b.test' }, 'email');
});

// --- /admin/roles ------------------------------------------------------------

test('roleHoldersResponseSchema lists userId, role and an ISO grantedAt or null', () => {
  ok('roleHoldersResponseSchema', { holders: [] });
  ok('roleHoldersResponseSchema', {
    holders: [
      { userId, role: 'admin', grantedAt: when },
      { userId: otherId, role: 'editor', grantedAt: null },
    ],
  });
  bad('roleHoldersResponseSchema', {
    holders: [{ userId: 'not-a-uuid', role: 'editor', grantedAt: null }],
  });
  bad('roleHoldersResponseSchema', {
    holders: [{ userId, role: 'owner', grantedAt: null }],
  });
  bad('roleHoldersResponseSchema', {
    holders: [{ userId, role: 'editor', grantedAt: 'yesterday' }],
  });
});

// --- /admin/role-changes -------------------------------------------------------

const change = {
  userId,
  role: 'reviewer',
  enabled: true,
  reason: 'Reviews HTML projects',
};

test('roleChangeBodySchema accepts a grantable role change and normalises the reason', () => {
  for (const role of grantable)
    for (const enabled of [true, false])
      ok('roleChangeBodySchema', { ...change, role, enabled });
  assert.deepEqual(
    ok('roleChangeBodySchema', {
      ...change,
      reason: '  Reviews HTML projects ',
    }),
    change,
  );
});

test('roleChangeBodySchema is strict and refuses admin, bad ids, bad flags and bad reasons', () => {
  bad('roleChangeBodySchema', { ...change, role: 'admin' }, 'admin');
  bad('roleChangeBodySchema', { ...change, role: 'owner' }, 'owner');
  bad('roleChangeBodySchema', { ...change, userId: 'abc' }, 'bad uuid');
  bad('roleChangeBodySchema', { ...change, enabled: 'true' }, 'string flag');
  bad('roleChangeBodySchema', { ...change, reason: 'ab' }, 'short reason');
  bad('roleChangeBodySchema', { ...change, reason: 'a\nb c' }, 'line feed');
  bad('roleChangeBodySchema', { ...change, actorId: otherId }, 'extra key');
  bad('roleChangeBodySchema', { ...change, email: 'a@b.test' }, 'email key');
  for (const key of Object.keys(change)) {
    const partial: Record<string, unknown> = { ...change };
    delete partial[key];
    bad('roleChangeBodySchema', partial, `missing ${key}`);
  }
});

test('roleChangeResponseSchema has changed or unchanged and an ISO time or null', () => {
  ok('roleChangeResponseSchema', { outcome: 'changed', occurredAt: when });
  ok('roleChangeResponseSchema', { outcome: 'unchanged', occurredAt: null });
  bad('roleChangeResponseSchema', { outcome: 'done', occurredAt: null });
  bad('roleChangeResponseSchema', { outcome: 'changed', occurredAt: 'now' });
});

// --- /admin/audit -------------------------------------------------------------------

// #115: audit ids are lowercase uuids from 0030; an event id is `${src}-${uuid}`.
const auditId = '5c1e9b62-3f0a-4d8e-9b71-0a6f2c4d8e13';
const otherAuditId = 'a7d04e85-12bc-4f39-8e60-b3c9d5f1a2e7';
const event = {
  id: `3-${auditId}`,
  occurredAt: when,
  action: 'role.grant',
  actor: { kind: 'user', userId },
  targetUserId: otherId,
  role: 'moderator',
  contentVersionId: null,
  reason: 'Moderates reports',
  // 37b: every event names its review, or null outside the review log.
  reviewId: null,
  // 37c: the reversal and rubric fields, null outside those actions.
  xpLedgerId: null,
  xpDelta: null,
  rubricVersion: null,
};

test('auditEventSchema accepts the five actions with a user or operator actor', () => {
  for (const action of [
    'role.grant',
    'role.revoke',
    'content.import',
    'content.review',
    'content.publish',
  ])
    ok('auditEventSchema', { ...event, action });
  ok('auditEventSchema', {
    ...event,
    actor: { kind: 'operator' },
    reason: null,
  });
  ok('auditEventSchema', {
    ...event,
    id: `2-${otherAuditId}`,
    action: 'content.publish',
    targetUserId: null,
    role: null,
    contentVersionId: otherId,
    reason: null,
  });
});

test('auditEventSchema is strict: no operator name, email or unknown action', () => {
  bad('auditEventSchema', { ...event, action: 'role.delete' }, 'action');
  bad('auditEventSchema', { ...event, role: 'owner' }, 'role');
  bad(
    'auditEventSchema',
    { ...event, operatorName: 'eslam_owner' },
    'operatorName',
  );
  bad('auditEventSchema', { ...event, email: 'a@b.test' }, 'email');
  bad(
    'auditEventSchema',
    { ...event, actor: { kind: 'system' } },
    'actor kind',
  );
  bad(
    'auditEventSchema',
    { ...event, actor: { kind: 'user' } },
    'user without id',
  );
  bad('auditEventSchema', { ...event, occurredAt: 'today' }, 'time');
  bad('auditEventSchema', { ...event, targetUserId: 'x' }, 'target uuid');
  bad('auditEventSchema', { ...event, id: 42 }, 'numeric id');
});

test('auditFeedResponseSchema has events and a nextCursor string or null', () => {
  ok('auditFeedResponseSchema', { events: [], nextCursor: null });
  ok('auditFeedResponseSchema', {
    events: [event],
    nextCursor: 'eyJhdCI6IjIwMjYifQ',
  });
  bad('auditFeedResponseSchema', { events: [event] }, 'missing nextCursor');
  bad('auditFeedResponseSchema', {
    events: [{ ...event, extra: 1 }],
    nextCursor: null,
  });
});

test('adminAuditCursorSchema accepts only keys Postgres can compare', () => {
  ok('adminAuditCursorSchema', { at: when, src: 3, id: auditId });
  ok('adminAuditCursorSchema', {
    at: '2026-12-12T10:15:30.123456Z',
    src: 1,
    id: otherAuditId,
  });
  ok('adminAuditCursorSchema', {
    at: '0001-01-01T00:00:00Z',
    src: 2,
    id: auditId,
  });
  bad(
    'adminAuditCursorSchema',
    { at: '0000-01-01T00:00:00Z', src: 3, id: auditId },
    'year 0000',
  );
  for (const day of ['2026-02-30', '2026-02-29', '2026-04-31'])
    bad(
      'adminAuditCursorSchema',
      { at: `${day}T00:00:00Z`, src: 3, id: auditId },
      `impossible date ${day}`,
    );
  ok('adminAuditCursorSchema', {
    at: '2028-02-29T00:00:00Z',
    src: 3,
    id: auditId,
  });
});

// #115 AC17: the event id is `${src}-${lowercase uuid}` and the cursor id is a
// lowercase uuid string; the old numeric forms are refused.
test('auditEventSchema: the id is <src 1-4>-<lowercase uuid>', () => {
  for (const src of [1, 2, 3, 4])
    ok('auditEventSchema', { ...event, id: `${src}-${auditId}` });
  for (const id of [
    '3-42',
    '3-1',
    42,
    `3-${auditId.toUpperCase()}`,
    `5-${auditId}`,
    `0-${auditId}`,
    auditId,
    `3-${auditId.replaceAll('-', '')}`,
    `3-{${auditId}}`,
    `3-${auditId}0`,
    ` 3-${auditId}`,
  ])
    bad('auditEventSchema', { ...event, id }, `id ${String(id)}`);
});

test('adminAuditCursorSchema: the id is a lowercase uuid string, never a number', () => {
  ok('adminAuditCursorSchema', { at: when, src: 4, id: auditId });
  for (const id of [
    7,
    1,
    Number.MAX_SAFE_INTEGER,
    '7',
    '9223372036854775807',
    auditId.toUpperCase(),
    `3-${auditId}`,
    auditId.replaceAll('-', ''),
    'not-a-uuid',
    '',
    null,
  ])
    bad('adminAuditCursorSchema', { at: when, src: 3, id }, `id ${String(id)}`);
  bad('adminAuditCursorSchema', { at: when, src: 3 }, 'missing id');
});

// admin-unpublish A14/A16 (spec .abdy/jobs/admin-unpublish/spec.md): the feed
// shows content withdrawals and discards. adminAuditActions gains
// content.withdraw and content.discard right after content.publish; every
// other value keeps its place.
test('admin-unpublish A16: adminAuditActions adds content.withdraw and content.discard after content.publish, order otherwise unchanged', () => {
  assert.deepEqual(api.adminAuditActions, [
    'role.grant',
    'role.revoke',
    'content.import',
    'content.review',
    'content.publish',
    'content.withdraw',
    'content.discard',
    'review.created',
    'review.claimed',
    'review.scored',
    'review.finalized',
    'review.appeal_opened',
    'review.appeal_assigned',
    'xp.reverse',
    'certificate.revoke',
    'rubric.approve',
  ]);
});

test('admin-unpublish A14: auditEventSchema accepts content.withdraw and content.discard events from the content log', () => {
  for (const action of ['content.withdraw', 'content.discard']) {
    ok('adminAuditActionSchema', action);
    ok('auditEventSchema', {
      ...event,
      id: `2-${otherAuditId}`,
      action,
      targetUserId: null,
      role: null,
      contentVersionId: otherId,
      reason: null,
    });
  }
  for (const action of ['content.delete', 'content.unpublish', 'withdraw'])
    bad('adminAuditActionSchema', action);
});
