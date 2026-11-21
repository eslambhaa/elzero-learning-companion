import type { ApiResult, SavedPreferences } from './api-preferences.ts';
import { safeNextPath } from './redirect.ts';

// Learners who have not finished onboarding go there first; any failure to
// read their preferences keeps the usual destination.
export function postSignInPath(
  next: string | null | undefined,
  preferences: ApiResult<SavedPreferences>,
): string {
  if (preferences.ok && preferences.data.onboardingCompletedAt === null) {
    return '/onboarding';
  }
  return safeNextPath(next);
}
