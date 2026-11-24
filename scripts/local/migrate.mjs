// Applies the Drizzle migrations to the LOCAL Supabase database with the
// owner connection from `supabase status`. Same as running
// `MIGRATION_DATABASE_URL=<local owner URL> pnpm --filter @elzero/database db:migrate`.
import { spawnSync } from 'node:child_process';
import { localStack, root } from './lib.mjs';

const stack = localStack();
const run = spawnSync('pnpm', ['--filter', '@elzero/database', 'db:migrate'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, MIGRATION_DATABASE_URL: stack.dbUrl },
});
process.exit(run.status ?? 1);
