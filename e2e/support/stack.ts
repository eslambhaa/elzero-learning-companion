import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './env';

const parse = (text: string) =>
  Object.fromEntries(
    text
      .split('\n')
      .map((line) => line.match(/^\s*([A-Z0-9_]+)=(.*)$/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => [m[1]!, m[2]!.trim().replace(/^"(.*)"$/, '$1')]),
  ) as Record<string, string>;

function local(value: string | undefined, name: string): string {
  if (!value) throw new Error(`supabase status gave no ${name}`);
  const host = new URL(value).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost')
    throw new Error(`${name} is not local (${host})`);
  return value;
}

// The settings for the API and web servers, as scripts/local/dev-local.mjs
// writes them, for the LOCAL stack only. The API gets the limited elzero_api
// role's URL; the web gets only browser-visible values.
export function serverEnv() {
  const status = parse(
    execFileSync('supabase', ['status', '-o', 'env'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  );
  const apiUrl = local(status.API_URL, 'API_URL');
  const dbUrl = new URL(local(status.DB_URL, 'DB_URL'));
  const publicKey = status.PUBLISHABLE_KEY || status.ANON_KEY;
  if (!publicKey) throw new Error('supabase status gave no publishable key');
  const dbFile = join(root, '.env.local.db');
  const password = existsSync(dbFile)
    ? parse(readFileSync(dbFile, 'utf8')).ELZERO_API_DB_PASSWORD
    : undefined;
  if (!password)
    throw new Error('no elzero_api credential; run pnpm local:api-role');
  dbUrl.username = 'elzero_api';
  dbUrl.password = password;
  return {
    api: {
      PORT: '3001',
      HOST: '127.0.0.1',
      SUPABASE_URL: apiUrl,
      DATABASE_URL: dbUrl.toString(),
    },
    web: {
      NEXT_PUBLIC_API_URL: 'http://127.0.0.1:3001',
      NEXT_PUBLIC_SUPABASE_URL: apiUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publicKey,
    },
  };
}
