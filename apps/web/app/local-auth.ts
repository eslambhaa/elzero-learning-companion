// Email and password sign-in exists only for the local Supabase stack, so QA
// can sign in as the seeded test learners. It is enabled only when the
// configured Supabase URL points at this machine; staging and production
// (https://<ref>.supabase.co) never show the form or accept the route.
const localHosts = new Set(['127.0.0.1', 'localhost']);

export function isLocalSupabaseUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      localHosts.has(url.hostname)
    );
  } catch {
    return false;
  }
}

export function localPasswordSignInEnabled(): boolean {
  return isLocalSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
}
