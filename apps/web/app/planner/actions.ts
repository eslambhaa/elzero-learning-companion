'use server';
import { idempotencyKeySchema, studySessionActionSchema } from '@elzero/shared';
import {
  getStudyToday,
  startStudySession,
  updateStudySession,
  type StudyError,
} from '../api-client';

// The timer controls call these; the API decides the owner from the session
// token, and every time comes from the server clock. Each returns the
// action's error, if any, and today's refreshed totals.
export async function startTimer(key: unknown) {
  const parsed = idempotencyKeySchema.safeParse(key);
  if (!parsed.success) return { error: 'invalid' as StudyError, today: null };
  const result = await startStudySession(parsed.data);
  return {
    error: result.ok ? null : result.error,
    today: await getStudyToday(),
  };
}
export async function sendTimerAction(id: unknown, action: unknown) {
  const parsed = studySessionActionSchema.safeParse({ action });
  if (typeof id !== 'string' || !parsed.success)
    return { error: 'invalid' as StudyError, today: null };
  const result = await updateStudySession(id, parsed.data.action);
  return {
    error: result.ok ? null : result.error,
    today: await getStudyToday(),
  };
}
export async function reloadToday() {
  return getStudyToday();
}
