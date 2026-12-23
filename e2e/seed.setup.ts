import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { test as setup } from '@playwright/test';
import { root } from './support/env';

// The local stack's test data, after the API is up (playwright.config.ts
// starts it): the two RLS-smoke learners, then the journeys' accounts,
// content and progress. Both scripts are local-only and idempotent.
setup('seed the local stack', async () => {
  setup.setTimeout(10 * 60_000);
  for (const script of ['scripts/local/seed.mjs', 'e2e/seed/seed-e2e.mjs'])
    execFileSync(process.execPath, [join(root, script)], {
      cwd: root,
      stdio: 'inherit',
    });
});
