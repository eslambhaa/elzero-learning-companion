import { randomUUID } from 'node:crypto';
import { account, setting, type Account } from './env';

// A learner's access token from the local Auth service (password grant), for
// checks the browser cannot make: reading back what the server stored, and
// sending a request with someone else's ids.
export async function token(label: Account): Promise<string> {
  const { email, password } = account(label);
  const key = setting('E2E_SUPABASE_PUBLISHABLE_KEY');
  const res = await fetch(
    `${setting('E2E_SUPABASE_URL')}/auth/v1/token?grant_type=password`,
    {
      method: 'POST',
      headers: {
        apikey: key,
        ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
    },
  );
  const body = (await res.json()) as { access_token?: string };
  if (res.status !== 200 || !body.access_token)
    throw new Error(`local sign-in failed for ${label} (HTTP ${res.status})`);
  return body.access_token;
}

export type ApiResponse = { status: number; body: any };

// A call to the local API with a bearer token (or none). Writes get a fresh
// Idempotency-Key unless one is given.
export async function api(
  path: string,
  bearer: string | null,
  init: { method?: string; body?: unknown; idempotencyKey?: string } = {},
): Promise<ApiResponse> {
  const method = init.method ?? 'GET';
  const write = method !== 'GET' && method !== 'HEAD';
  const res = await fetch(`${setting('E2E_API_URL')}${path}`, {
    method,
    headers: {
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(init.body !== undefined
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(write
        ? { 'Idempotency-Key': init.idempotencyKey ?? randomUUID() }
        : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body };
}
