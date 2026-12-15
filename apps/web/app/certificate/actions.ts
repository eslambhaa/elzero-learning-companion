'use server';
import {
  certificateIssueSchema,
  certificateShareUpdateSchema,
} from '@elzero/shared';
import { issueCertificate, setCertificateShare } from '../api-client';

// The API decides the learner from the session token, checks 100% Full Track
// and creates the code; this only forwards the name the learner confirmed.
export async function issueAction(printedName: unknown) {
  const parsed = certificateIssueSchema.safeParse({ printedName });
  if (!parsed.success) return 'invalid_request';
  const result = await issueCertificate(parsed.data.printedName);
  return result.ok ? null : result.error;
}

// The learner's public link switch (#128, 36c). The API decides the learner
// from the session token and makes the share code; this only forwards the
// switch with the verification code of the certificate the page showed and,
// when turning off, the share code it showed (round 5). Resolves to
// { share } or { error }.
export async function setShareAction(
  enabled: unknown,
  verificationCode: unknown,
  shareCode?: unknown,
) {
  const parsed = certificateShareUpdateSchema.safeParse(
    enabled === true
      ? { enabled, verificationCode }
      : { enabled, verificationCode, shareCode },
  );
  if (!parsed.success) return { error: 'invalid_request' as const };
  const result = await setCertificateShare(parsed.data);
  return result.ok ? { share: result.data.share } : { error: result.error };
}
