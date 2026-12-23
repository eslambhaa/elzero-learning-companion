'use server';
import { revalidatePath } from 'next/cache';
import {
  contentKeySchema,
  idempotencyKeySchema,
  lessonInstanceSchema,
} from '@elzero/shared';
import { currentAccountMark } from '../../account-mark';
import {
  getLessonNote,
  recordLessonCompletion,
  saveLessonNote,
  type LessonCompletionError,
} from '../../api-client';

// The notes panel saves and reloads through these; the API decides the owner
// from the session token and validates the body.
export async function saveNote(key: string, body: unknown) {
  return saveLessonNote(key, body);
}
export async function reloadNote(key: string) {
  return getLessonNote(key);
}

// The "mark lesson complete" button records a self-report through this. The
// API takes the learner from the session token, so no one else's lesson can
// be marked from here; the attempt is the idempotency key of one page mount.
// `account` is the mark of the account the page was rendered for: when the
// browser is now signed in as someone else, nothing is recorded (#187). The
// mark only narrows: it is never sent to the API or logged.
const accountMarkShape = /^[0-9a-f]{64}$/;

// `instance` is the lesson read's mark of the published item (#187 item 3).
// The API refuses it as lesson_changed once the key names a new publication;
// a page without one (an older API) records as before.
export async function markLessonComplete(
  lessonKey: unknown,
  attempt: unknown,
  account?: unknown,
  instance?: unknown,
): Promise<
  | { ok: true; completedAt: string }
  | { ok: false; error: LessonCompletionError | 'accountChanged' }
> {
  const key = contentKeySchema.safeParse(lessonKey);
  const idempotencyKey = idempotencyKeySchema.safeParse(attempt);
  const lessonInstance =
    instance === undefined || instance === null
      ? undefined
      : lessonInstanceSchema.safeParse(instance);
  if (
    !key.success ||
    !idempotencyKey.success ||
    (lessonInstance && !lessonInstance.success)
  )
    return { ok: false, error: 'invalid' };
  const current = await currentAccountMark();
  if (current === null) return { ok: false, error: 'unauthenticated' };
  if (
    typeof account !== 'string' ||
    !accountMarkShape.test(account) ||
    account !== current
  )
    return { ok: false, error: 'accountChanged' };
  const result = await recordLessonCompletion(
    key.data,
    idempotencyKey.data,
    lessonInstance?.data,
  );
  if (!result.ok) return result;
  revalidatePath(`/learn/${encodeURIComponent(key.data)}`);
  return { ok: true, completedAt: result.data.progress.completedAt };
}
