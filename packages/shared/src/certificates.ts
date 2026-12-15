import { z } from 'zod';

// Unofficial Full Track certificate (#36, 36a). The certificate is issued by
// Elzero Learning Companion and never by Elzero Web School; every surface
// shows the PRD §22.3 sentence below.
export const CERTIFICATE_UNOFFICIAL_AR =
  'شهادة إكمال غير رسمية، وليست صادرة من أكاديمية الزيرو';
export const CERTIFICATE_UNOFFICIAL_EN =
  'Unofficial completion certificate, not issued by Elzero Web School.';

// Verification code: 20 random bytes in lower-case Crockford base32, 32
// characters with no padding. The alphabet has no i, l, o or u. The same
// pattern is checked in migration 0024; keep both equal.
export const verificationCodeAlphabet = '0123456789abcdefghjkmnpqrstvwxyz';
export const verificationCodePattern = /^[0-9a-hjkmnp-tv-z]{32}$/;
const MAX_CODE_INPUT = 64;

// Canonical form or null. Accepts the display form (upper case, groups
// joined by "-"), spaces and the Crockford substitutions i/l -> 1, o -> 0.
// Input over 64 characters is refused before any processing.
export function normalizeVerificationCode(input: string): string | null {
  if (typeof input !== 'string' || input.length > MAX_CODE_INPUT) return null;
  const code = input
    .trim()
    .toLowerCase()
    .replace(/[\s-]/g, '')
    .replace(/[il]/g, '1')
    .replace(/o/g, '0');
  return verificationCodePattern.test(code) ? code : null;
}

// Display form: upper case, 8 groups of 4 joined by "-" (39 characters).
export function formatVerificationCode(code: string): string {
  return (code.toUpperCase().match(/.{1,4}/g) ?? []).join('-');
}

// Share code (#128, 36c): the separate random code of the optional public
// link. 15 random bytes in the same lower-case Crockford alphabet, 24
// characters with no padding, so it can never be read as a verification code
// (32 characters) or the reverse. The same pattern is checked in migration
// 0033; keep both equal.
export const shareCodePattern = /^[0-9a-hjkmnp-tv-z]{24}$/;

// Canonical form or null. Trims and lower-cases only: links are copied, not
// typed, so no look-alike mapping. Input over 64 characters is refused
// before any processing.
export function normalizeShareCode(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > MAX_CODE_INPUT) return null;
  const code = input.trim().toLowerCase();
  return shareCodePattern.test(code) ? code : null;
}

export const PRINTED_NAME_MIN = 2;
export const PRINTED_NAME_MAX = 80;
const namePattern = /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u;
const invisibleOrEnclosing = /\p{Default_Ignorable_Code_Point}|\p{Me}/u;
// Real names stack up to three or four marks on one letter (Arabic shadda
// with a vowel; Hindi nukta, vowel sign and anusvara; Hebrew shin dot,
// dagesh and vowel); five or more is Zalgo-style text.
const stackedMarks = /\p{M}{5}/u;

// The name printed on the certificate, typed by the learner. NFC, one space
// between words, trimmed, 2-80 code points, letters (any script) with
// spaces, dots, apostrophes and hyphens, and at least 2 letters. Digits,
// symbols such as @ / :, emoji, control and format characters (bidi
// overrides, zero-width) are refused, so no link, email or handle prints.
export const printedNameSchema = z
  .string()
  .max(1000)
  .transform((value) => value.normalize('NFC').replace(/\s+/gu, ' ').trim())
  .pipe(
    z.string().refine((value) => {
      const length = [...value].length;
      if (length < PRINTED_NAME_MIN || length > PRINTED_NAME_MAX) return false;
      if (!namePattern.test(value)) return false;
      // Invisible letters (Hangul fillers, the combining grapheme joiner),
      // enclosing marks and long runs of stacked marks print as a blank or
      // overflow the layout.
      if (invisibleOrEnclosing.test(value) || stackedMarks.test(value))
        return false;
      return (value.match(/\p{L}/gu) ?? []).length >= 2;
    }, 'Invalid printed name'),
  );

export const certificateIssueSchema = z
  .object({ printedName: printedNameSchema })
  .strict();
export type CertificateIssue = z.infer<typeof certificateIssueSchema>;

export const certificateStatusSchema = z.enum(['active', 'revoked']);
export type CertificateStatus = z.infer<typeof certificateStatusSchema>;

export const certificateViewSchema = z
  .object({
    verificationCode: z.string().regex(verificationCodePattern),
    printedName: z
      .string()
      .min(1)
      .max(PRINTED_NAME_MAX * 4),
    status: certificateStatusSchema,
    issuedAt: z.string().datetime(),
    revokedAt: z.string().datetime().nullable(),
  })
  .strict();
export type CertificateView = z.infer<typeof certificateViewSchema>;

// The learner's public link (#128): off, or on with its share code and the
// time it was made.
export const certificateShareSchema = z.discriminatedUnion('enabled', [
  z.object({ enabled: z.literal(false) }).strict(),
  z
    .object({
      enabled: z.literal(true),
      shareCode: z.string().regex(shareCodePattern),
      sharedAt: z.string().datetime(),
    })
    .strict(),
]);
export type CertificateShare = z.infer<typeof certificateShareSchema>;

// The switch (#128). Every change names the certificate the page showed, by
// its verification code (never the share code), so a tab left open for one
// account cannot change another account's link after a sign-in elsewhere.
// Turning off also names the share code the page showed, so it retires only
// that link. The API compares both with the token's account.
export const certificateShareUpdateSchema = z.discriminatedUnion('enabled', [
  z
    .object({
      enabled: z.literal(true),
      verificationCode: z.string().regex(verificationCodePattern),
    })
    .strict(),
  z
    .object({
      enabled: z.literal(false),
      verificationCode: z.string().regex(verificationCodePattern),
      shareCode: z.string().regex(shareCodePattern),
    })
    .strict(),
]);
export type CertificateShareUpdate = z.infer<
  typeof certificateShareUpdateSchema
>;

export const certificateShareResponseSchema = z
  .object({ share: certificateShareSchema })
  .strict();
export type CertificateShareResponse = z.infer<
  typeof certificateShareResponseSchema
>;

// suggestedName is always null in 36a: no profile name exists yet, and the
// Google/GitHub identity is never used.
export const certificateMeResponseSchema = z.discriminatedUnion('state', [
  z
    .object({
      state: z.literal('locked'),
      fullTrackPercent: z.number().min(0).max(100).nullable(),
    })
    .strict(),
  z
    .object({
      state: z.literal('eligible'),
      suggestedName: z.string().nullable(),
    })
    .strict(),
  z
    .object({
      state: z.literal('issued'),
      certificate: certificateViewSchema,
      // The API always sends it (#128). Optional so a web deployed before
      // the API still renders the page, without the share card.
      share: certificateShareSchema.optional(),
    })
    .strict(),
]);
export type CertificateMeResponse = z.infer<typeof certificateMeResponseSchema>;

export const certificateIssueResponseSchema = z
  .object({ certificate: certificateViewSchema })
  .strict();
export type CertificateIssueResponse = z.infer<
  typeof certificateIssueResponseSchema
>;

// The public verification body, also used for a shared link (#128). A revoked certificate shows only its status
// and revocation date.
export const certificateVerifyResponseSchema = z.union([
  z
    .object({
      status: z.literal('active'),
      printedName: z
        .string()
        .min(1)
        .max(PRINTED_NAME_MAX * 4),
      issuedAt: z.string().datetime(),
    })
    .strict(),
  z
    .object({
      status: z.literal('revoked'),
      revokedAt: z.string().datetime(),
    })
    .strict(),
]);
export type CertificateVerifyResponse = z.infer<
  typeof certificateVerifyResponseSchema
>;
