'use server';
import {
  contentKeySchema,
  idempotencyKeySchema,
  reviewActionSchema,
  studySessionActionSchema,
  weekPlanPutSchema,
} from '@elzero/shared';
import {
  getStudyToday,
  saveReview,
  saveWeekPlan,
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

// The week plan form and the review actions (#84c). Each checks its input
// with the shared schema before any request and returns only the error kind;
// the page then refreshes to read the API's own result.
export async function saveWeekPlanAction(minutes: unknown) {
  const parsed = weekPlanPutSchema.safeParse({ minutes });
  if (!parsed.success) return { error: 'invalid' as StudyError };
  const result = await saveWeekPlan(parsed.data.minutes);
  return { error: result.ok ? null : result.error };
}
export async function saveReviewAction(lessonKey: unknown, action: unknown) {
  const key = contentKeySchema.safeParse(lessonKey);
  const parsed = reviewActionSchema.safeParse(action);
  if (!key.success || !parsed.success)
    return { error: 'invalid' as StudyError };
  const result = await saveReview(key.data, parsed.data);
  return { error: result.ok ? null : result.error };
}
