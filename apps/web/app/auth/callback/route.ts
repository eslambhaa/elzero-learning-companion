import { NextResponse, type NextRequest } from 'next/server';
import { safeNextPath } from '../../redirect';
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
  const { error: exchangeError } =
    await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) return toLogin('failed');
  return NextResponse.redirect(
    new URL(safeNextPath(params.get('next')), request.url),
  );
}
