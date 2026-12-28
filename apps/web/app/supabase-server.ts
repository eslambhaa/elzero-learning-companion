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
// The name and email of the sign-in account, or null when signed out. Only for
// showing them back to that learner on their own private profile.
export async function getSignedInIdentity(): Promise<SignedInIdentity | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    const { full_name: fullName, name } = data.user.user_metadata;
    const shown = [fullName, name].find(
      (value): value is string => typeof value === 'string' && !!value.trim(),
    );
    return {
      name: shown?.trim().slice(0, 100) ?? null,
      email: data.user.email || null,
    };
  } catch {
    return null;
  }
}
export type SignedInIdentity = { name: string | null; email: string | null };
