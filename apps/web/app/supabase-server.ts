import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { cache } from 'react';

// Returns null when Supabase is not configured; callers treat that as signed out.
export async function createSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  const store = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            store.set(name, value, options),
          );
        } catch {
          // Server Components cannot set cookies; middleware refreshes them.
        }
      },
    },
  });
}
// One verified getUser() per server request: the layout and the page both ask,
// and React's cache() shares the answer within a request. The user id, or
// null when signed out, on an error or when Supabase is not configured.
const getVerifiedUserId = cache(async (): Promise<string | null> => {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    return !error && data.user ? data.user.id : null;
  } catch {
    return null;
  }
});
export async function getSignedIn() {
  return (await getVerifiedUserId()) !== null;
}
// The verified user id, or null when signed out. Only for scoping data the
// learner already owns, such as local note drafts.
export async function getSignedInUserId() {
  return getVerifiedUserId();
}
