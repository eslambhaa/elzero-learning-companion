'use server';
import { checkJobCreateSchema, gradingReportSchema } from '@elzero/shared';
import {
  createCheckJob,
  reportCheckJob,
  type CheckResult,
} from '../../api-client';

// The check runner calls these; the API decides the owner from the session
// token and the database decides every state, including needs_review.
export async function startCheck(input: unknown): Promise<CheckResult> {
  const parsed = checkJobCreateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  return createCheckJob(parsed.data.submissionId, parsed.data.contentBytes);
}
export async function reportCheck(
  id: unknown,
  report: unknown,
): Promise<CheckResult> {
  const parsed = gradingReportSchema.safeParse(report);
  if (typeof id !== 'string' || !parsed.success)
    return { ok: false, error: 'invalid' };
  return reportCheckJob(id, parsed.data);
}
