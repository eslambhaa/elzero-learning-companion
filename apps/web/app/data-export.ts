import { createSupabaseServerClient } from './supabase-server';

// Server-only (#40 40f, AC-16): the learner's data export from the API's
// GET /v1/me/export, with the session's access token. The API reads only the
// token's own rows; this module passes the body through after checking that
// it is an export. Every failure maps to a fixed kind; the token and the
// body are never logged.
export type DataExportError = 'unauthenticated' | 'unavailable' | 'failed';
export type DataExportResult =
  { ok: true; body: string } | { ok: false; error: DataExportError };

// An export reads every own table, so it may take longer than a page read.
const timeoutMs = 10000;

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

function isExport(text: string) {
  try {
    const value: unknown = JSON.parse(text);
    return (
      typeof value === 'object' &&
      value !== null &&
      (value as { format?: unknown }).format ===
        'elzero-learning-companion-export' &&
      (value as { version?: unknown }).version === 1 &&
      typeof (value as { data?: unknown }).data === 'object'
    );
  } catch {
    return false;
  }
}

export async function requestDataExport(): Promise<DataExportResult> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL('/v1/me/export', base), {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 401) return { ok: false, error: 'unauthenticated' };
    if (response.status === 429 || response.status === 503)
      return { ok: false, error: 'unavailable' };
    if (!response.ok) return { ok: false, error: 'failed' };
    const body = await response.text();
    return isExport(body) ? { ok: true, body } : { ok: false, error: 'failed' };
  } catch {
    // An invalid URL, network error or timeout.
    return { ok: false, error: 'unavailable' };
  }
}
