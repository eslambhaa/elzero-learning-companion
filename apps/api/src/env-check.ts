import { authConfigFromSupabaseUrl } from './auth.js';

// #112 112b (items 11 and 20): what the API needs before it starts, and how
// loud it logs. Names only: no function here ever returns a value.
type Env = Record<string, string | undefined>;

// Production is NODE_ENV=production, or a Render instance (Render sets
// RENDER=true at runtime; NODE_ENV stays unset there because the build needs
// dev dependencies, docs/deploy.md Step 5).
export function isProduction(env: Env) {
  return env.NODE_ENV === 'production' || env.RENDER === 'true';
}

const present = (value: string | undefined) =>
  value !== undefined && value.trim() !== '';

// The required variables that are missing or unusable, in a fixed order.
// Outside production nothing is required: the API starts and answers 503
// (no database) or 401 (no Supabase URL), as before.
export function productionEnvProblems(env: Env): string[] {
  if (!isProduction(env)) return [];
  const problems: string[] = [];
  if (!present(env.DATABASE_URL)) problems.push('DATABASE_URL');
  if (!authConfigFromSupabaseUrl(env.SUPABASE_URL?.trim()))
    problems.push('SUPABASE_URL');
  if (!present(env.HOST)) problems.push('HOST');
  return problems;
}

export function startupEnvError(env: Env): string | null {
  const problems = productionEnvProblems(env);
  if (problems.length === 0) return null;
  return `The API will not start in production: set ${problems.join(', ')} (missing or invalid; see docs/deploy.md).`;
}

const levels = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace']);

// LOG_LEVEL when it names a level, else info; never debug or trace in
// production.
export function logLevel(env: Env) {
  const wanted = env.LOG_LEVEL?.trim().toLowerCase() ?? '';
  if (!levels.has(wanted)) return 'info';
  if (isProduction(env) && (wanted === 'debug' || wanted === 'trace'))
    return 'info';
  return wanted;
}
