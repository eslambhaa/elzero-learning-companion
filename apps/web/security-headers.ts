// #112 112a: the web app's security headers, set by middleware.ts on every
// page and route response (next.config.ts stays untouched).
//
// The full Content-Security-Policy ships as Content-Security-Policy-Report-
// Only until a live browser check (docs/security-report.md says how to
// switch it to enforcing); only frame-ancestors is enforced now, together
// with X-Frame-Options.
//
// script-src uses 'unsafe-inline', not a nonce. The check and preview frames
// are sandboxed srcdoc documents, and a srcdoc document inherits the page's
// policy on top of its own: a nonce, a hash or 'strict-dynamic' here would
// switch 'unsafe-inline' off and block the frames' own nonce'd scripts. The
// same inheritance is why style-src keeps 'unsafe-inline' and worker-src
// allows blob: (the JS check's Worker). Each frame keeps its own stricter
// policy (check-runner.ts, js-check.ts).

// The YouTube IFrame Player API script and its embed frames (lesson page).
const youtube = 'https://www.youtube.com';
const youtubeNoCookie = 'https://www.youtube-nocookie.com';
// OAuth providers the sign-in form is redirected to, through Supabase Auth
// (form-action also covers the redirects after a form post).
const oauthHosts = ['https://github.com', 'https://accounts.google.com'];

const hsts = 'max-age=31536000; includeSubDomains';

// Device features the app never uses. Fullscreen, autoplay, encrypted-media
// and picture-in-picture stay at their defaults for the YouTube player.
const permissionsPolicy = [
  'camera',
  'microphone',
  'geolocation',
  'payment',
  'usb',
  'serial',
  'hid',
  'bluetooth',
  'midi',
  'display-capture',
  'browsing-topics',
]
  .map((feature) => `${feature}=()`)
  .join(', ');

function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

export function contentSecurityPolicy({
  supabaseUrl,
  development = false,
}: {
  supabaseUrl?: string;
  development?: boolean;
}) {
  const supabase = originOf(supabaseUrl);
  const withSupabase = (sources: string[]) =>
    supabase ? [...sources, supabase] : sources;
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    [
      'script-src',
      [
        "'self'",
        "'unsafe-inline'",
        youtube,
        // next dev evaluates modules; a production build never does.
        ...(development ? ["'unsafe-eval'"] : []),
      ],
    ],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:']],
    ['font-src', ["'self'", 'data:']],
    ['connect-src', withSupabase(["'self'"])],
    ['frame-src', [youtube, youtubeNoCookie]],
    ['worker-src', ["'self'", 'blob:']],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', [...withSupabase(["'self'"]), ...oauthHosts]],
    ['frame-ancestors', ["'none'"]],
  ];
  return directives
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ');
}

export function securityHeaders(options: {
  supabaseUrl?: string;
  development?: boolean;
}): Record<string, string> {
  return {
    'Strict-Transport-Security': hsts,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "frame-ancestors 'none'",
    'Content-Security-Policy-Report-Only': contentSecurityPolicy(options),
    'Permissions-Policy': permissionsPolicy,
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
}

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

// A write (POST, PUT, PATCH, DELETE) whose Origin header names another host,
// or the opaque "null" origin, is cross-site. Next checks server actions
// itself; this also covers the route handlers (/auth/*). A request with no
// Origin header (not sent by a browser form or fetch) is left to the route.
// The Origin's host is compared with the host the browser asked for
// (x-forwarded-host, then host), as Next's server-action check does: on
// `next start` request.nextUrl is built from the server's own hostname
// (localhost), so a visit at 127.0.0.1 or a LAN address would be refused.
export function crossSiteWrite(request: {
  method: string;
  headers: Headers;
  nextUrl: { host: string };
}) {
  if (safeMethods.has(request.method.toUpperCase())) return false;
  const origin = request.headers.get('origin');
  if (origin === null) return false;
  const host =
    request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    request.headers.get('host') ||
    request.nextUrl.host;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}
