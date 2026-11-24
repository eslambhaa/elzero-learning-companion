import { NextResponse, type NextRequest } from 'next/server';
import { getSavedPreferences } from '../../api-client';
import { localPasswordSignInEnabled } from '../../local-auth';
import { postSignInPath } from '../../post-sign-in';
import { safeNextPath } from '../../redirect';
import { createSupabaseServerClient } from '../../supabase-server';

// Local-only email and password sign-in for the seeded test learners. Outside
// the local Supabase stack this route does not exist (404).
export async function POST(request: NextRequest) {
  if (!localPasswordSignInEnabled()) {
    return new NextResponse(null, { status: 404 });
  }
  const form = await request.formData();
  const email = form.get('email');
  const password = form.get('password');
  const next = form.get('next');
  const nextPath = safeNextPath(typeof next === 'string' ? next : null);
  // Only fixed codes reach /login; Auth error text is never forwarded.
  const toLogin = (reason: string) =>
    NextResponse.redirect(
      new URL(
        `/login?error=${reason}&next=${encodeURIComponent(nextPath)}`,
        request.url,
      ),
      303,
    );
  if (
    typeof email !== 'string' ||
    typeof password !== 'string' ||
    !email.trim() ||
    !password
  ) {
    return toLogin('credentials');
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) return toLogin('unavailable');
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error || !data.session) return toLogin('credentials');
  // Same destination rules as the OAuth callback.
  const preferences = await getSavedPreferences(data.session.access_token);
  return NextResponse.redirect(
    new URL(postSignInPath(nextPath, preferences), request.url),
    303,
  );
}
