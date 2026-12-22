import { z } from 'zod';

// Admin roles and audit trail (#37, 37a): the contracts of /v1/admin/me,
// /v1/admin/roles, /v1/admin/role-changes and /v1/admin/audit. No response
// carries an email, a provider name or the operator's login name.
export const adminRoles = [
  'admin',
  'editor',
  'publisher',
  'reviewer',
  'moderator',
] as const;
export const grantableRoles = [
  'editor',
  'publisher',
  'reviewer',
  'moderator',
] as const;
export const adminRoleSchema = z.enum(adminRoles);
export const grantableRoleSchema = z.enum(grantableRoles);
export type AdminRole = z.infer<typeof adminRoleSchema>;
export type GrantableRole = z.infer<typeof grantableRoleSchema>;

export const adminReasonMinLength = 3;
export const adminReasonMaxLength = 500;

// A reason is shown in the audit log, so it is checked as stored: NFC,
// trimmed of Unicode whitespace, 3 to 500 code points, not only whitespace,
// and without control, format, line separator or paragraph separator
// characters (line feed included). The database applies the same rule
// (migration 0025, admin_private.valid_reason).
export const adminReasonSchema = z
  .string()
  .max(4 * adminReasonMaxLength)
  .transform((value) => value.normalize('NFC').trim())
  .refine((value) => {
    const length = [...value].length;
    return (
      length >= adminReasonMinLength &&
      length <= adminReasonMaxLength &&
      /\S/u.test(value) &&
      !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
    );
  });

const roleFlags = z
  .object({
    admin: z.boolean(),
    editor: z.boolean(),
    publisher: z.boolean(),
    reviewer: z.boolean(),
    moderator: z.boolean(),
  })
  .strict();
export const adminMeResponseSchema = z.object({ roles: roleFlags }).strict();
export type AdminMeResponse = z.infer<typeof adminMeResponseSchema>;

export const roleHolderSchema = z
  .object({
    userId: z.string().uuid(),
    role: adminRoleSchema,
    grantedAt: z.string().datetime().nullable(),
  })
  .strict();
export const roleHoldersResponseSchema = z
  .object({ holders: z.array(roleHolderSchema) })
  .strict();
export type RoleHolder = z.infer<typeof roleHolderSchema>;
export type RoleHoldersResponse = z.infer<typeof roleHoldersResponseSchema>;

export const roleChangeBodySchema = z
  .object({
    userId: z.string().uuid(),
    role: grantableRoleSchema,
    enabled: z.boolean(),
    reason: adminReasonSchema,
  })
  .strict();
export type RoleChangeBody = z.infer<typeof roleChangeBodySchema>;
export const roleChangeResponseSchema = z
  .object({
    outcome: z.enum(['changed', 'unchanged']),
    occurredAt: z.string().datetime().nullable(),
  })
  .strict();
export type RoleChangeResponse = z.infer<typeof roleChangeResponseSchema>;

export const adminAuditActions = [
  'role.grant',
  'role.revoke',
  'content.import',
  'content.review',
  'content.publish',
  // admin-unpublish: a publication withdrawn, a draft discarded (0035).
  'content.withdraw',
  'content.discard',
  'review.created',
  'review.claimed',
  'review.scored',
  'review.finalized',
  'review.appeal_opened',
  'review.appeal_assigned',
  // 37c: audited admin actions (migration 0027).
  'xp.reverse',
  'certificate.revoke',
  'rubric.approve',
] as const;
export const adminAuditActionSchema = z.enum(adminAuditActions);
export type AdminAuditAction = z.infer<typeof adminAuditActionSchema>;

export const auditEventSchema = z
  .object({
    // `${src}-${uuid}`: unique across the four merged logs. The uuid is
    // lowercase, as Postgres prints it.
    id: z
      .string()
      .regex(
        /^[1-4]-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      ),
    occurredAt: z.string().datetime(),
    action: adminAuditActionSchema,
    actor: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('user'), userId: z.string().uuid() }).strict(),
      z.object({ kind: z.literal('operator') }).strict(),
      // A review event with no actor: the review was opened by the system,
      // or the acting account was deleted.
      z.object({ kind: z.literal('none') }).strict(),
    ]),
    targetUserId: z.string().uuid().nullable(),
    role: adminRoleSchema.nullable(),
    contentVersionId: z.string().uuid().nullable(),
    reason: z.string().nullable(),
    // Set for review events (source 4) only. Scores, feedback, total and
    // verdict never appear in the feed.
    reviewId: z.string().uuid().nullable(),
    // Set for xp.reverse only: the reversed award and the (negative) amount.
    xpLedgerId: z.string().uuid().nullable(),
    xpDelta: z.number().int().nullable(),
    // Set for rubric.approve only. A revoked certificate is named by its
    // learner (targetUserId); its row id and code never appear.
    rubricVersion: z.number().int().positive().nullable(),
  })
  .strict();
export type AuditEvent = z.infer<typeof auditEventSchema>;
export const auditFeedResponseSchema = z
  .object({
    events: z.array(auditEventSchema),
    nextCursor: z.string().nullable(),
  })
  .strict();
export type AuditFeedResponse = z.infer<typeof auditFeedResponseSchema>;

export const auditFeedDefaultLimit = 50;
export const auditFeedMaxLimit = 100;
export const auditFeedQuerySchema = z
  .object({
    cursor: z.string().min(1).max(512).optional(),
    limit: z
      .string()
      .regex(/^[1-9]\d{0,2}$/)
      .transform(Number)
      .pipe(z.number().int().min(1).max(auditFeedMaxLimit))
      .optional(),
  })
  .passthrough();

// The opaque audit cursor, decoded: the (occurred_at, src, id) key of the
// last event of a page. The time keeps microseconds. Every value that passes
// is also a valid Postgres timestamptz and uuid, so a tampered cursor is a
// 400 and never a database error: the date exists, the year is 0001 or later
// (Postgres has no year 0000) and the id is a lowercase uuid, as Postgres
// prints it (migration 0030).
export const adminAuditCursorSchema = z
  .object({
    at: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/)
      .refine((value) => !value.startsWith('0000'))
      // Date rolls an impossible day over (2026-02-30 becomes March 2), but
      // Postgres refuses it, so the date part must survive a round trip.
      .refine((value) => {
        const time = Date.parse(value);
        return (
          !Number.isNaN(time) &&
          new Date(time).toISOString().slice(0, 10) === value.slice(0, 10)
        );
      }),
    src: z.number().int().min(1).max(4),
    id: z
      .string()
      .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
  })
  .strict();
