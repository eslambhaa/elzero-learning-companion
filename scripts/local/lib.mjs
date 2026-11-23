// Shared helpers for the local Supabase scripts. Local development only:
// every script refuses to talk to anything but 127.0.0.1/localhost.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

// Generated local credentials. Both files match `.env.*` in .gitignore.
export const seedFile = join(root, '.env.local.seed');
export const dbFile = join(root, '.env.local.db');

export function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function parseEnv(text) {
  const out = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    out[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1');
  }
  return out;
}

export function readEnvFile(path) {
  return existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {};
}

// Writes owner-only (0600) env files; values are never printed.
export function writeEnvFile(path, header, values) {
  const body = Object.entries(values)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  writeFileSync(path, `# ${header}\n${body}\n`, { mode: 0o600 });
}

export function generated(bytes = 24) {
  return randomBytes(bytes).toString('hex');
}

function assertLocal(value, label) {
  const host = new URL(value).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') {
    fail(`${label} is not local (${host}); these scripts are local-only.`);
  }
}

// Reads `supabase status -o env`. Fails with a hint when the stack is down.
export function localStack() {
  let text;
  try {
    text = execFileSync('supabase', ['status', '-o', 'env'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const detail = String(error.stderr ?? '')
      .split('\n')
      .filter((l) => l && !l.startsWith('WARN'))
      .join(' ');
    fail(
      `local Supabase is not running (${detail || 'no status'}). See docs/environments.md, Local Supabase.`,
    );
  }
  const env = parseEnv(text);
  const apiUrl = env.API_URL;
  const dbUrl = env.DB_URL;
  // Newer CLIs print publishable/secret keys; older ones only anon/service_role.
  const publicApiKey = env.PUBLISHABLE_KEY || env.ANON_KEY;
  const adminApiKey = env.SECRET_KEY || env.SERVICE_ROLE_KEY;
  if (!apiUrl || !dbUrl || !publicApiKey || !adminApiKey) {
    fail('unexpected `supabase status` output; is the stack fully started?');
  }
  assertLocal(apiUrl, 'API_URL');
  assertLocal(dbUrl, 'DB_URL');
  return { apiUrl, dbUrl, publicApiKey, adminApiKey };
}

// URL for the limited API role on the local database.
export function apiRoleUrl(dbUrl, pass) {
  const url = new URL(dbUrl);
  url.username = 'elzero_api';
  url.password = pass;
  return url.toString();
}

// `postgres` is a dependency of @elzero/database; resolve it from there.
export function sqlClient(url) {
  const require = createRequire(join(root, 'packages/database/package.json'));
  const postgres = require('postgres');
  return postgres(url, { max: 1, onnotice: () => {} });
}

// `admin` uses the local secret key (scripts only); `bearer` is a user's token.
export async function authFetch(stack, path, options = {}) {
  const { admin = false, bearer, headers = {}, ...init } = options;
  const apiKey = admin ? stack.adminApiKey : stack.publicApiKey;
  // Legacy JWT keys also go in Authorization; new sb_* keys must not.
  const token = bearer ?? (apiKey.startsWith('eyJ') ? apiKey : undefined);
  const res = await fetch(`${stack.apiUrl}${path}`, {
    ...init,
    headers: {
      apikey: apiKey,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
      ...headers,
    },
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

export async function signIn(stack, email, pass) {
  const res = await authFetch(stack, '/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email, password: pass }),
  });
  if (res.status !== 200 || !res.body?.access_token) {
    fail(
      `sign-in failed for ${email} (HTTP ${res.status}). Run \`pnpm local:seed\`.`,
    );
  }
  return { accessToken: res.body.access_token, userId: res.body.user.id };
}

export const learners = [
  { label: 'A', email: 'learner-a@example.test' },
  { label: 'B', email: 'learner-b@example.test' },
];
