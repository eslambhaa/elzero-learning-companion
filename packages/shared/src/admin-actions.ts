import { z } from 'zod';
import { adminReasonSchema } from './admin-roles.js';
import {
  certificateStatusSchema,
  normalizeVerificationCode,
  verificationCodePattern,
} from './certificates.js';
import { challengeSeedSchema } from './challenges.js';

// Rewards view and audited admin actions (#37, 37c): the contracts of
// /v1/admin/rewards-config, /v1/admin/xp, /v1/admin/xp-reversals,
// /v1/admin/certificates, /v1/admin/certificate-revocations and
// /v1/admin/rubrics. No response carries an email, a provider name, the
// operator's login name, a certificate row id or a ledger reason or
// reviewer id. An admin's reason is validated like a role change reason.

const iso = z.string().datetime();

// The rewards configuration of the running API, read only (owner default 8
// of #37: values change only through a code change).
export const rewardsConfigViewSchema = z
  .object({
    version: z.number().int().positive(),
    xp: z
      .object({
        assignment_pass: z.number().int().nonnegative(),
        project_accepted: z.number().int().nonnegative(),
        placement_pass: z.number().int().nonnegative(),
      })
      .strict(),
    levels: z.array(z.number().int().nonnegative()),
    challenges: z.array(challengeSeedSchema),
  })
  .strict();
export type RewardsConfigView = z.infer<typeof rewardsConfigViewSchema>;

export const adminXpQuerySchema = z
  .object({ userId: z.string().uuid() })
  .strict();
export type AdminXpQuery = z.infer<typeof adminXpQuerySchema>;

export const xpEventKindSchema = z.enum([
  'assignment_pass',
  'project_accepted',
  'placement_pass',
  'challenge_verified',
]);
export const adminXpRowSchema = z
  .object({
    id: z.string().uuid(),
    entryKind: z.enum(['award', 'reversal']),
    eventKind: xpEventKindSchema,
    sourceId: z.string().min(1).max(200),
    awardVersion: z.number().int().positive(),
    xp: z.number().int(),
    createdAt: iso,
    reversesId: z.string().uuid().nullable(),
    // The time of the row that reversed this award.
    reversedAt: iso.nullable(),
    // Whether this admin may reverse the row: a live award that is not a
    // challenge award, of another learner.
    reversible: z.boolean(),
  })
  .strict();
export type AdminXpRow = z.infer<typeof adminXpRowSchema>;
export const adminXpResponseSchema = z
  .object({
    userId: z.string().uuid(),
    balance: z.number().int(),
    level: z.number().int().positive(),
    nextLevelAt: z.number().int().positive().nullable(),
    // The database returns at most the newest 100 rows.
    rows: z.array(adminXpRowSchema).max(100),
    // True when older rows than the newest 100 exist.
    more: z.boolean(),
  })
  .strict();
export type AdminXpResponse = z.infer<typeof adminXpResponseSchema>;

export const xpReversalBodySchema = z
  .object({
    userId: z.string().uuid(),
    ledgerId: z.string().uuid(),
    reason: adminReasonSchema,
  })
  .strict();
export type XpReversalBody = z.infer<typeof xpReversalBodySchema>;
export const xpReversalResponseSchema = z
  .object({
    outcome: z.enum(['reversed', 'unchanged']),
    occurredAt: iso.nullable(),
    xpDelta: z.number().int().negative().nullable(),
    // Challenge awards taken back because their evidence was reversed.
    challengesTakenBack: z.number().int().nonnegative(),
  })
  .strict();
export type XpReversalResponse = z.infer<typeof xpReversalResponseSchema>;

// A verification code in the display or canonical form, normalized; a code
// that does not normalize is refused.
const verificationCodeInput = z
  .string()
  .max(64)
  .transform((value, ctx) => {
    const code = normalizeVerificationCode(value);
    if (code === null) {
      ctx.addIssue({ code: 'custom' });
      return z.NEVER;
    }
    return code;
  });
// Exactly one of userId or code.
export const adminCertificateQuerySchema = z.union([
  z.object({ userId: z.string().uuid() }).strict(),
  z.object({ code: verificationCodeInput }).strict(),
]);
export type AdminCertificateQuery = z.infer<typeof adminCertificateQuerySchema>;

export const adminCertificateSchema = z
  .object({
    userId: z.string().uuid(),
    verificationCode: z.string().regex(verificationCodePattern),
    printedName: z.string().min(1).max(80),
    status: certificateStatusSchema,
    issuedAt: iso,
    revokedAt: iso.nullable(),
    // The published Front-End version the certificate was measured on.
    contentVersionId: z.string().uuid(),
  })
  .strict();
export type AdminCertificate = z.infer<typeof adminCertificateSchema>;
export const adminCertificateResponseSchema = z
  .object({ certificate: adminCertificateSchema })
  .strict();
export type AdminCertificateResponse = z.infer<
  typeof adminCertificateResponseSchema
>;

export const certificateRevocationBodySchema = z
  .object({ userId: z.string().uuid(), reason: adminReasonSchema })
  .strict();
export type CertificateRevocationBody = z.infer<
  typeof certificateRevocationBodySchema
>;
export const certificateRevocationResponseSchema = z
  .object({
    outcome: z.enum(['revoked', 'unchanged']),
    occurredAt: iso.nullable(),
    revokedAt: iso,
  })
  .strict();
export type CertificateRevocationResponse = z.infer<
  typeof certificateRevocationResponseSchema
>;

export const rubricVersionSchema = z
  .object({
    version: z.number().int().positive(),
    status: z.enum(['draft', 'approved']),
    createdAt: iso,
    total: z.number().int().nonnegative(),
    criteria: z.array(
      z
        .object({
          key: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
          maxPoints: z.number().int().min(1).max(100),
          position: z.number().int().positive(),
        })
        .strict(),
    ),
    // The newest approval record, or null (v1 was approved when the
    // database was set up, without one).
    approval: z
      .object({
        occurredAt: iso,
        by: z.enum(['operator', 'admin']),
        reason: z.string().nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type RubricVersion = z.infer<typeof rubricVersionSchema>;
export const rubricVersionsResponseSchema = z
  .object({ versions: z.array(rubricVersionSchema) })
  .strict();
export type RubricVersionsResponse = z.infer<
  typeof rubricVersionsResponseSchema
>;
