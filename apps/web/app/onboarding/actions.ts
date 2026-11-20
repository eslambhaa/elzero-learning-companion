'use server';

import { cookies } from 'next/headers';
import { savePreferences } from '../api-client';
import type { ApiErrorKind, OnboardingValues } from '../api-preferences';

const cookieOptions = {
  path: '/',
  maxAge: 31536000,
  sameSite: 'lax',
  httpOnly: false,
} as const;

// Sends only the five onboarding fields; the API validates them. On success
// the shell's locale and theme cookies follow the saved values.
export async function saveOnboarding(
  values: OnboardingValues,
): Promise<{ ok: true } | { ok: false; error: ApiErrorKind }> {
  const result = await savePreferences({
    locale: values.locale,
    theme: values.theme,
    timeZone: values.timeZone,
    dailyMinutesGoal: values.dailyMinutesGoal,
    dailyTasksGoal: values.dailyTasksGoal,
    completeOnboarding: true,
  });
  if (!result.ok) return { ok: false, error: result.error };
  const store = await cookies();
  if (result.data.locale) {
    store.set('elzero-locale', result.data.locale, cookieOptions);
  }
  if (result.data.theme) {
    store.set('elzero-theme', result.data.theme, cookieOptions);
  }
  return { ok: true };
}
