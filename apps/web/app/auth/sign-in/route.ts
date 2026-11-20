import { NextResponse, type NextRequest } from 'next/server';
import { safeNextPath } from '../../redirect';
import { createSupabaseServerClient } from '../../supabase-server';

const providers = ['google', 'github'] as const;
type Provider = (typeof providers)[number];

function toLogin(request: NextRequest, error: string) {
  return NextResponse.redirect(
    new URL(`/login?error=${error}`, request.url),
    303,
  );
}
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const provider = form.get('provider');
  if (!providers.includes(provider as Provider)) {
    return toLogin(request, 'failed');
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) return toLogin(request, 'unavailable');
  const next = form.get('next');
  const callback = new URL('/auth/callback', request.url);
  callback.searchParams.set(
    'next',
    safeNextPath(typeof next === 'string' ? next : null),
  );
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: provider as Provider,
    options: { redirectTo: callback.toString() },
  });
  if (error || !data.url) return toLogin(request, 'failed');
  return NextResponse.redirect(data.url, 303);
}
