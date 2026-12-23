import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { crossSiteWrite, securityHeaders } from './security-headers';

// Refreshes Supabase session cookies and sets the security headers (#112);
// never redirects or blocks a route, except a cross-site write (403).
export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const security = securityHeaders({
    supabaseUrl: url,
    development: process.env.NODE_ENV === 'development',
  });
  const secure = (response: NextResponse) => {
    for (const [name, value] of Object.entries(security))
      response.headers.set(name, value);
    return response;
  };
  if (crossSiteWrite(request))
    return secure(new NextResponse('Forbidden', { status: 403 }));
  let response = NextResponse.next({ request });
  if (!url || !key) return secure(response);
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        Object.entries(headers).forEach(([name, value]) =>
          response.headers.set(name, value),
        );
      },
    },
  });
  await supabase.auth.getClaims();
  return secure(response);
}
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
