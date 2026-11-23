import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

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
export async function getSignedIn() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return false;
  try {
    const { data, error } = await supabase.auth.getUser();
    return !error && Boolean(data.user);
  } catch {
    return false;
  }
}
// The verified user id, or null when signed out. Only for scoping data the
// learner already owns, such as local note drafts.
export async function getSignedInUserId() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    return !error && data.user ? data.user.id : null;
  } catch {
    return null;
  }
}
