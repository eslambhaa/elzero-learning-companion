'use server';
import { revalidatePath } from 'next/cache';
import {
  assignmentKeySchema,
  checkJobCreateSchema,
  githubRepositoryUrlSchema,
  gradingReportSchema,
  idempotencyKeySchema,
} from '@elzero/shared';
import {
  createCheckJob,
  createSubmission,
  reportCheckJob,
  type CheckResult,
} from '../../api-client';
import type { SubmitState } from './assignment-copy';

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

// Records the learner's GitHub link as an unverified submission. The view
// binds the route's key; the API checks the stage and the learner again. On
// an error the typed text goes back so the field keeps it.
export async function submitLink(
  assignmentKey: unknown,
  _previous: SubmitState,
  form: FormData,
): Promise<SubmitState> {
  const raw = form.get('githubUrl');
  const value = typeof raw === 'string' ? raw.slice(0, 500) : '';
  const key = assignmentKeySchema.safeParse(assignmentKey);
  const githubUrl = githubRepositoryUrlSchema.safeParse(raw);
  const attempt = idempotencyKeySchema.safeParse(form.get('key'));
  if (!key.success || !githubUrl.success || !attempt.success)
    return { status: 'error', error: 'invalid', value };
  const result = await createSubmission(
    { assignmentKey: key.data, githubUrl: githubUrl.data },
    attempt.data,
  );
  if (!result.ok) return { status: 'error', error: result.error, value };
  revalidatePath(`/assignments/${encodeURIComponent(key.data)}`);
  return { status: 'saved' };
}
