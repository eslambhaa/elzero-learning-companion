'use server';

import { cookies } from 'next/headers';
import { preferencesPatchSchema } from '@elzero/shared';
import { savePreferences } from '../api-client';
import type {
  ApiErrorKind,
  ApiResult,
  SavedPreferences,
} from '../api-preferences';

// The settings page's own writes (#85a). The API decides the learner from the
// session token; these forward only the fields this page owns, checked with
// the shared patch schema. Onboarding is never completed from here.

const cookieOptions = {
  path: '/',
  maxAge: 31536000,
  sameSite: 'lax',
  httpOnly: false,
} as const;
const displayFields: readonly string[] = ['locale', 'theme'];
const studyFields: readonly string[] = [
  'timeZone',
  'dailyMinutesGoal',
  'dailyTasksGoal',
];
const invalid = { ok: false as const, error: 'invalid' as const };
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;

/**
 * Saves the language or the theme to the account; only once the API accepts
 * it does the shell's cookie follow, so a failed save changes nothing.
 */
export async function saveDisplayAction(
  field: unknown,
  value: unknown,
  ...extra: unknown[]
): Promise<{ ok: true } | { ok: false; error: ApiErrorKind }> {
  if (
    extra.length > 0 ||
    typeof field !== 'string' ||
    !displayFields.includes(field) ||
    value === undefined
  )
    return invalid;
  const parsed = preferencesPatchSchema.safeParse({ [field]: value });
  if (!parsed.success) return invalid;
  const sent = field === 'locale' ? parsed.data.locale : parsed.data.theme;
  if (sent === undefined) return invalid;
  const result = await savePreferences({ [field]: sent });
  if (!result.ok) return { ok: false, error: result.error };
  const store = await cookies();
  store.set(`elzero-${field}`, sent, cookieOptions);
  return { ok: true };
}

/** Saves the time zone and the daily goals that changed, nothing else. */
export async function saveStudyAction(
  patch: unknown,
  ...extra: unknown[]
): Promise<ApiResult<SavedPreferences>> {
  if (extra.length > 0 || !isPlainObject(patch)) return invalid;
  const keys = Object.keys(patch);
  if (keys.length === 0 || !keys.every((key) => studyFields.includes(key)))
    return invalid;
  const parsed = preferencesPatchSchema.safeParse(patch);
  if (!parsed.success) return invalid;
  return savePreferences(parsed.data);
}
