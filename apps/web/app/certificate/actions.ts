'use server';
import { certificateIssueSchema } from '@elzero/shared';
import { issueCertificate } from '../api-client';

// The API decides the learner from the session token, checks 100% Full Track
// and creates the code; this only forwards the name the learner confirmed.
export async function issueAction(printedName: unknown) {
  const parsed = certificateIssueSchema.safeParse({ printedName });
  if (!parsed.success) return 'invalid_request';
  const result = await issueCertificate(parsed.data.printedName);
  return result.ok ? null : result.error;
}
