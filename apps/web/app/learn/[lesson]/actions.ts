'use server';
import { revalidatePath } from 'next/cache';
import { contentKeySchema, idempotencyKeySchema } from '@elzero/shared';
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
export async function markLessonComplete(
  lessonKey: unknown,
  attempt: unknown,
): Promise<
  | { ok: true; completedAt: string }
  | { ok: false; error: LessonCompletionError }
> {
  const key = contentKeySchema.safeParse(lessonKey);
  const idempotencyKey = idempotencyKeySchema.safeParse(attempt);
  if (!key.success || !idempotencyKey.success)
    return { ok: false, error: 'invalid' };
  const result = await recordLessonCompletion(key.data, idempotencyKey.data);
  if (!result.ok) return result;
  revalidatePath(`/learn/${encodeURIComponent(key.data)}`);
  return { ok: true, completedAt: result.data.progress.completedAt };
}
