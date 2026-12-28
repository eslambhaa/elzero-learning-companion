'use server';
import { revalidatePath } from 'next/cache';
import {
  assignmentKeySchema,
  checkJobCreateSchema,
  codeDraftPutSchema,
  githubRepositoryUrlSchema,
  gradingReportSchema,
  idempotencyKeySchema,
  submissionCodeSchema,
  taskFor,
  wroteCode,
} from '@elzero/shared';
import {
  createCheckJob,
  createSubmission,
  getCodeDraft,
  reportCheckJob,
  saveCodeDraft,
  type CheckResult,
} from '../../api-client';
import { forEditorAccount, type CodeDraftResult } from '../../code-draft-sync';
import { getSignedInUserId } from '../../supabase-server';
import type { CodeSubmitResult, SubmitState } from './assignment-copy';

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

// Records the code in the editor as an unverified submission of an
// on-platform task (0044). The view binds the route's key; the API checks
// the task, the stage and the learner again. The code is inert text.
export async function submitCode(
  assignmentKey: unknown,
  code: unknown,
  key: unknown,
): Promise<CodeSubmitResult> {
  const assignment = assignmentKeySchema.safeParse(assignmentKey);
  const body = submissionCodeSchema.safeParse(code);
  const attempt = idempotencyKeySchema.safeParse(key);
  if (!assignment.success || !body.success || !attempt.success)
    return { ok: false, error: 'invalid' };
  const task = taskFor(assignment.data);
  if (!task || !wroteCode(task.starter, body.data))
    return { ok: false, error: 'invalid' };
  const result = await createSubmission(
    { assignmentKey: assignment.data, code: body.data },
    attempt.data,
  );
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath(`/assignments/${encodeURIComponent(assignment.data)}`);
  return { ok: true, submissionId: result.data.submission.id };
}

// The learner's code editor draft (#126). The API decides the owner from the
// session token, checks the stage and the base version, and stores the draft
// as inert text. The editor passes the account it opened with; when the
// session is now another account, nothing is sent (#126 round 3).
export async function loadDraft(
  assignmentKey: unknown,
  expectedUserId: unknown,
): Promise<CodeDraftResult> {
  const key = assignmentKeySchema.safeParse(assignmentKey);
  if (!key.success) return { status: 'invalid' };
  return forEditorAccount(expectedUserId, getSignedInUserId, () =>
    getCodeDraft(key.data),
  );
}
export async function saveDraft(
  assignmentKey: unknown,
  expectedUserId: unknown,
  body: unknown,
): Promise<CodeDraftResult> {
  const key = assignmentKeySchema.safeParse(assignmentKey);
  const parsed = codeDraftPutSchema.safeParse(body);
  if (!key.success || !parsed.success) return { status: 'invalid' };
  return forEditorAccount(expectedUserId, getSignedInUserId, () =>
    saveCodeDraft(key.data, parsed.data),
  );
}
