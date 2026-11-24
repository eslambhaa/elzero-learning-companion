import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  isLocalSupabaseUrl,
  localPasswordSignInEnabled,
} from './local-auth.ts';

function withSupabaseUrl(value: string | undefined, run: () => void) {
  const saved = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (value === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = value;
  try {
    run();
  } finally {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = saved;
  }
}

test('local password sign-in is shown for a local Supabase URL', () => {
  for (const url of [
    'http://127.0.0.1:54331',
    'http://localhost:54331',
    'https://localhost',
  ]) {
    withSupabaseUrl(url, () =>
      assert.equal(localPasswordSignInEnabled(), true),
    );
  }
});

test('local password sign-in is hidden for any non-local Supabase URL', () => {
  for (const url of [
    undefined,
    '',
    'https://abcdefghijkl.supabase.co',
    'https://staging.example.com',
    'http://127.0.0.1.example.com',
    'http://localhost.example.com',
    'http://10.0.0.5:54331',
    'http://[::1]:54331',
    'ftp://127.0.0.1',
    'not a url',
  ]) {
    withSupabaseUrl(url, () =>
      assert.equal(localPasswordSignInEnabled(), false, String(url)),
    );
  }
  assert.equal(isLocalSupabaseUrl('https://xyz.supabase.co'), false);
});

test('the login form and the password route are both behind the local gate', () => {
  const page = readFileSync(
    new URL('./login/page.tsx', import.meta.url),
    'utf8',
  );
  assert.match(page, /localPasswordSignInEnabled\(\)\s*&&/);
  const route = readFileSync(
    new URL('./auth/password/route.ts', import.meta.url),
    'utf8',
  );
  assert.match(route, /if \(!localPasswordSignInEnabled\(\)\)/);
  assert.match(route, /signInWithPassword/);
  assert.match(route, /postSignInPath/);
});
