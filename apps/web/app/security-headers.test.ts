import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NextRequest } from 'next/server';
import { securityHeaders } from '../security-headers.ts';
import { middleware } from '../middleware.ts';
import { checkDocument, previewDocument } from './check-runner.ts';
import { jsCheckPolicy } from './js-check.ts';

// #112 112a (items 4, 13, 14, 16): the web app's security headers, the CSRF
// origin check in the middleware, and the proof that the browser never calls
// the API directly (so the API needs no CORS). The full Content-Security-
// Policy ships report-only until a live check; frame-ancestors is enforced.
const supabaseUrl = 'https://project-ref.supabase.co';
const publishable = 'publishable-test-value';
const parse = (policy: string) =>
  new Map(
    policy
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter((parts) => parts[0])
      .map(([name, ...sources]) => [name, sources] as const),
  );
const reportOnly = (development = false) =>
  parse(
    securityHeaders({ supabaseUrl, development })[
      'Content-Security-Policy-Report-Only'
    ],
  );
const sources = (policy: Map<string, readonly string[]>, name: string) => {
  const value = policy.get(name);
  assert.ok(value, `${name} is set`);
  return value;
};

test('112a W1: HSTS (no preload), nosniff, referrer, frame and opener headers', () => {
  const headers = securityHeaders({ supabaseUrl });
  assert.equal(
    headers['Strict-Transport-Security'],
    'max-age=31536000; includeSubDomains',
  );
  assert.doesNotMatch(headers['Strict-Transport-Security'], /preload/);
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['Cross-Origin-Opener-Policy'], 'same-origin');
});

test("112a W2: only frame-ancestors 'none' is enforced; the full policy is report-only", () => {
  const headers = securityHeaders({ supabaseUrl });
  assert.equal(headers['Content-Security-Policy'], "frame-ancestors 'none'");
  assert.deepEqual(sources(reportOnly(), 'frame-ancestors'), ["'none'"]);
});

test('112a W3: the report-only policy allows Next, the YouTube player and the Supabase sign-in', () => {
  const policy = reportOnly();
  assert.deepEqual(sources(policy, 'default-src'), ["'self'"]);
  assert.deepEqual(sources(policy, 'object-src'), ["'none'"]);
  assert.deepEqual(sources(policy, 'base-uri'), ["'self'"]);
  const script = sources(policy, 'script-src');
  assert.ok(script.includes("'self'"), 'Next chunks');
  assert.ok(!script.includes("'unsafe-eval'"), 'no eval in production');
  // The player script the lesson page loads, read from the page itself.
  const lessonView = readFileSync(
    new URL('./learn/[lesson]/lesson-view.tsx', import.meta.url),
    'utf8',
  );
  const playerApi = /const playerApi = '([^']+)'/.exec(lessonView)?.[1];
  assert.ok(playerApi, 'lesson-view names the player script');
  assert.ok(script.includes(new URL(playerApi).origin), 'YouTube player API');
  const frames = sources(policy, 'frame-src');
  for (const host of [
    'https://www.youtube.com',
    'https://www.youtube-nocookie.com',
  ])
    assert.ok(frames.includes(host), `frame-src ${host}`);
  const forms = sources(policy, 'form-action');
  for (const host of [
    "'self'",
    supabaseUrl,
    'https://github.com',
    'https://accounts.google.com',
  ])
    assert.ok(forms.includes(host), `form-action ${host}`);
  assert.ok(sources(policy, 'connect-src').includes(supabaseUrl));
  assert.ok(sources(policy, 'connect-src').includes("'self'"));
  assert.ok(
    sources(reportOnly(true), 'script-src').includes("'unsafe-eval'"),
    'next dev needs eval',
  );
  // No Supabase variable: the policy still holds, without that origin.
  const bare = parse(
    securityHeaders({})['Content-Security-Policy-Report-Only'],
  );
  assert.deepEqual(sources(bare, 'form-action').slice(0, 1), ["'self'"]);
  assert.ok(!sources(bare, 'form-action').includes('undefined'));
});

test('112a W4: the sandboxed srcdoc check frames inherit the page policy, so it allows what their own policies use', () => {
  const policy = reportOnly();
  const script = sources(policy, 'script-src');
  // A nonce, a hash or 'strict-dynamic' would switch 'unsafe-inline' off
  // and block the frames' own nonce'd scripts.
  assert.ok(script.includes("'unsafe-inline'"));
  assert.deepEqual(
    script.filter((s) => /^'(nonce-|sha(256|384|512)-|strict-dynamic)/.test(s)),
    [],
  );
  assert.ok(sources(policy, 'style-src').includes("'unsafe-inline'"));
  assert.ok(sources(policy, 'worker-src').includes('blob:'));
  const nonce = 'a'.repeat(32);
  const frames = [
    /content="([^"]+)"/.exec(checkDocument('<p></p>', '', nonce))?.[1],
    /content="([^"]+)"/.exec(previewDocument('<p></p>', ''))?.[1],
    jsCheckPolicy(nonce),
  ];
  for (const frame of frames) {
    assert.ok(frame, 'frame policy read');
    const child = parse(frame);
    if (child.get('script-src')?.some((s) => s.startsWith("'nonce-")))
      assert.ok(script.includes("'unsafe-inline'"), 'inline nonce script');
    if (child.get('style-src')?.includes("'unsafe-inline'"))
      assert.ok(sources(policy, 'style-src').includes("'unsafe-inline'"));
    if (child.get('worker-src')?.includes('blob:'))
      assert.ok(sources(policy, 'worker-src').includes('blob:'));
  }
});

test('112a W5: Permissions-Policy turns off device features and leaves the YouTube player its own', () => {
  const policy = securityHeaders({ supabaseUrl })['Permissions-Policy'];
  const features = new Map(
    policy.split(',').map((part) => {
      const [name, value] = part.trim().split('=');
      return [name, value] as const;
    }),
  );
  for (const name of ['camera', 'microphone', 'geolocation', 'payment', 'usb'])
    assert.equal(features.get(name), '()', `${name} off`);
  for (const name of [
    'fullscreen',
    'autoplay',
    'encrypted-media',
    'picture-in-picture',
  ])
    assert.ok(!features.has(name), `${name} untouched`);
});

const withEnv = async <T>(
  values: Record<string, string | undefined>,
  run: () => Promise<T>,
) => {
  const saved = Object.fromEntries(
    Object.keys(values).map((name) => [name, process.env[name]]),
  );
  for (const [name, value] of Object.entries(values))
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  try {
    return await run();
  } finally {
    for (const [name, value] of Object.entries(saved))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  }
};
const request = (
  path: string,
  init: { method?: string; headers?: Record<string, string> } = {},
) => new NextRequest(new URL(path, 'https://app.example'), init);
const assertHeaders = (response: Response, label: string) => {
  assert.equal(
    response.headers.get('strict-transport-security'),
    'max-age=31536000; includeSubDomains',
    label,
  );
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(
    response.headers.get('content-security-policy'),
    "frame-ancestors 'none'",
  );
  assert.match(
    response.headers.get('content-security-policy-report-only') ?? '',
    /default-src 'self'/,
  );
  assert.ok(response.headers.get('permissions-policy'));
  assert.equal(
    response.headers.get('referrer-policy'),
    'strict-origin-when-cross-origin',
  );
  assert.equal(
    response.headers.get('cross-origin-opener-policy'),
    'same-origin',
  );
};

test('112a W6: the middleware sets the headers with and without the Supabase variables', async () => {
  const bare = await withEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: undefined,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: undefined,
    },
    () => middleware(request('/dashboard')),
  );
  assertHeaders(bare, 'no Supabase env');
  const configured = await withEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishable,
    },
    () => middleware(request('/dashboard')),
  );
  assertHeaders(configured, 'Supabase env set, no session');
  assert.match(
    configured.headers.get('content-security-policy-report-only') ?? '',
    new RegExp(`form-action [^;]*${supabaseUrl.replace(/\./g, '\\.')}`),
  );
});

test('112a W7: a cross-site write is refused before any route; same-site and reads pass', async () => {
  await withEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: undefined,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: undefined,
    },
    async () => {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
        for (const origin of ['https://evil.example', 'null']) {
          const refused = await middleware(
            request('/auth/password', { method, headers: { origin } }),
          );
          assert.equal(refused.status, 403, `${method} from ${origin}`);
          assertHeaders(refused, 'refusal');
        }
      const sameSite = await middleware(
        request('/auth/password', {
          method: 'POST',
          headers: { origin: 'https://app.example' },
        }),
      );
      assert.notEqual(sameSite.status, 403);
      // Self-hosted (`next start`): nextUrl says localhost, but the browser
      // asked for 127.0.0.1, so the Origin is compared with the Host header.
      const selfHosted = await middleware(
        new NextRequest('http://localhost:3000/auth/sign-out', {
          method: 'POST',
          headers: {
            host: '127.0.0.1:3000',
            origin: 'http://127.0.0.1:3000',
          },
        }),
      );
      assert.notEqual(selfHosted.status, 403);
      const forwarded = await middleware(
        new NextRequest('http://localhost:3000/auth/sign-out', {
          method: 'POST',
          headers: {
            host: 'localhost:3000',
            'x-forwarded-host': 'app.example',
            origin: 'https://app.example',
          },
        }),
      );
      assert.notEqual(forwarded.status, 403);
      const foreignWithHost = await middleware(
        new NextRequest('http://localhost:3000/auth/sign-out', {
          method: 'POST',
          headers: {
            host: '127.0.0.1:3000',
            origin: 'https://evil.example',
          },
        }),
      );
      assert.equal(foreignWithHost.status, 403);
      const noOrigin = await middleware(
        request('/auth/sign-out', { method: 'POST' }),
      );
      assert.notEqual(noOrigin.status, 403);
      const read = await middleware(
        request('/login', { headers: { origin: 'https://evil.example' } }),
      );
      assert.notEqual(read.status, 403);
    },
  );
});

// The API answers no CORS (apps/api security-headers.test.ts); this holds
// because only server code calls it: no client component reads the API URL
// or imports a value from the API client.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return ['.ts', '.tsx'].includes(extname(name)) &&
      !/\.test\.tsx?$/.test(name)
      ? [full]
      : [];
  });
}
test('112a W8: the browser never calls the API directly', () => {
  const clients = files(fileURLToPath(new URL('.', import.meta.url))).filter(
    (file) => /^['"]use client['"]/m.test(readFileSync(file, 'utf8')),
  );
  assert.ok(clients.length > 5, 'client components found');
  for (const file of clients) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /NEXT_PUBLIC_API_URL/, file);
    const valueImports = source.replace(
      /import\s+type\s+[^;]*?from\s+['"][^'"]+['"];?/gs,
      '',
    );
    // Any remaining import or dynamic import of the client carries values.
    assert.doesNotMatch(
      valueImports,
      /(from\s*|import\s*\(?\s*|require\s*\(\s*)['"][^'"]*api-client['"]/,
      file,
    );
  }
});
