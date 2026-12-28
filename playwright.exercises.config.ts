import { defineConfig, devices } from '@playwright/test';

// The on-platform exercises' reference solutions and starters, run through
// the real check documents in Chromium. No server, database or account: the
// `exercises` job of the ci workflow runs it on every push.
export default defineConfig({
  testDir: './e2e/exercises',
  outputDir: './test-results/exercises',
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  timeout: 30_000,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'] },
});
