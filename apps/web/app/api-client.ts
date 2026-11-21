import { roadmapResponseSchema, type RoadmapResponse } from '@elzero/shared';
import {
  errorKindForStatus,
  isSavedPreferences,
  type ApiResult,
  type SavedPreferences,
} from './api-preferences';
import { createSupabaseServerClient } from './supabase-server';

// Server-only: calls the API with the learner's Supabase access token. Every
// failure maps to a fixed error kind; the token is never logged or returned.
const timeoutMs = 3000;

async function sessionToken() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

async function preferencesRequest(
  init: { method: 'GET' } | { method: 'PATCH'; body: object },
  accessToken?: string,
): Promise<ApiResult<SavedPreferences>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = accessToken ?? (await sessionToken());
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL('/v1/me/preferences', base), {
      method: init.method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.method === 'PATCH' && { 'content-type': 'application/json' }),
      },
      ...(init.method === 'PATCH' && { body: JSON.stringify(init.body) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return { ok: false, error: errorKindForStatus(response.status) };
    }
    const data: unknown = await response.json().catch(() => null);
    return isSavedPreferences(data)
      ? { ok: true, data }
      : { ok: false, error: 'failed' };
  } catch {
    // An invalid URL, network error or timeout.
    return { ok: false, error: 'unavailable' };
  }
}

// Uses the current session unless the caller passes a fresh access token.
export function getSavedPreferences(accessToken?: string) {
  return preferencesRequest({ method: 'GET' }, accessToken);
}
export function savePreferences(patch: object) {
  return preferencesRequest({ method: 'PATCH', body: patch });
}

export async function getRoadmap(): Promise<ApiResult<RoadmapResponse>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL('/v1/tracks/front-end', base), {
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok)
      return { ok: false, error: errorKindForStatus(response.status) };
    const result = roadmapResponseSchema.safeParse(await response.json());
    return result.success
      ? { ok: true, data: result.data }
      : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}
