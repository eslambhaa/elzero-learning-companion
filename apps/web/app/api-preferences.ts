import type { Locale, Theme } from './preferences';

// Mirrors the provisional bounds in the API contract (@elzero/shared), which
// await owner review. The API remains the validating boundary.
export const goalBounds = {
  dailyMinutesGoal: { min: 5, max: 480 },
  dailyTasksGoal: { min: 1, max: 20 },
} as const;

export type SavedPreferences = {
  locale: Locale | null;
  theme: Theme | null;
  timeZone: string | null;
  dailyMinutesGoal: number | null;
  dailyTasksGoal: number | null;
  onboardingCompletedAt: string | null;
};
export type OnboardingValues = {
  locale: string;
  theme: string;
  timeZone: string;
  dailyMinutesGoal: number;
  dailyTasksGoal: number;
};
export type ApiErrorKind =
  'unauthenticated' | 'invalid' | 'unavailable' | 'failed';
export type ApiResult<T> =
  { ok: true; data: T } | { ok: false; error: ApiErrorKind };

function oneOf(value: unknown, allowed: readonly unknown[]) {
  return value === null || allowed.includes(value);
}
function isString(value: unknown) {
  return value === null || typeof value === 'string';
}
function isGoal(value: unknown) {
  return value === null || (Number.isInteger(value) && Number(value) > 0);
}

// Accepts only the exact preferences response shape.
export function isSavedPreferences(value: unknown): value is SavedPreferences {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    Object.keys(record).length === 6 &&
    oneOf(record.locale, ['en', 'ar']) &&
    oneOf(record.theme, ['light', 'dark']) &&
    isString(record.timeZone) &&
    isGoal(record.dailyMinutesGoal) &&
    isGoal(record.dailyTasksGoal) &&
    isString(record.onboardingCompletedAt) &&
    (record.onboardingCompletedAt === null ||
      !Number.isNaN(Date.parse(String(record.onboardingCompletedAt))))
  );
}

export function errorKindForStatus(status: number): ApiErrorKind {
  if (status === 400) return 'invalid';
  if (status === 401) return 'unauthenticated';
  if (status === 503) return 'unavailable';
  return 'failed';
}
