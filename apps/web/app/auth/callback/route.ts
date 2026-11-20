import { NextResponse, type NextRequest } from 'next/server';
import { getSavedPreferences } from '../../api-client';
import { postSignInPath } from '../../post-sign-in';
import { createSupabaseServerClient } from '../../supabase-server';

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const error = params.get('error');
  const code = params.get('code');
  // Provider error text is never forwarded; only fixed codes reach /login.
  const toLogin = (reason: string) =>
    NextResponse.redirect(new URL(`/login?error=${reason}`, request.url));
  if (error === 'access_denied') return toLogin('cancelled');
  if (error || !code) return toLogin('failed');
  const supabase = await createSupabaseServerClient();
  if (!supabase) return toLogin('unavailable');
  const { data, error: exchangeError } =
    await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) return toLogin('failed');
  // Learners who have not finished onboarding go there first; if the API
  // cannot answer within its timeout, sign-in lands where it did before.
  const accessToken = data.session?.access_token;
  const preferences = accessToken
    ? await getSavedPreferences(accessToken)
    : ({ ok: false, error: 'unauthenticated' } as const);
  return NextResponse.redirect(
    new URL(postSignInPath(params.get('next'), preferences), request.url),
  );
}
