import { defineConfig, devices } from '@playwright/test';
import { serverEnv } from './e2e/support/stack';

// Browser journeys (#40 40b) and accessibility checks (40c) against the LOCAL
// Supabase stack, the built API and the built web app. Not part of `pnpm
// test`; CI runs them in the separate `e2e` workflow. See e2e/README.md.
//
// With E2E_START_SERVERS=1 Playwright starts the built API (3001) and web
// (3000) itself; otherwise start them first (for example `pnpm dev:local`).
const start = process.env.E2E_START_SERVERS === '1';
const env = start ? serverEnv() : null;
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI
    ? [['list'], ['github'], ['html', { open: 'never' }]]
    : [['list']],
  use: {
    baseURL,
    locale: 'en-US',
    timezoneId: 'UTC',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
  },
  projects: [
    { name: 'seed', testMatch: /seed\.setup\.ts/ },
    { name: 'auth', testMatch: /auth\.setup\.ts/, dependencies: ['seed'] },
    {
      name: 'journeys',
      testMatch: /journeys\/.*\.spec\.ts/,
      dependencies: ['auth'],
    },
    { name: 'a11y', testMatch: /a11y\/.*\.spec\.ts/, dependencies: ['auth'] },
  ],
  webServer: env
    ? [
        {
          command: 'node apps/api/dist/index.js',
          url: 'http://127.0.0.1:3001/health',
          // Warnings and errors only: request lines would drown the report.
          env: { ...env.api, LOG_LEVEL: 'warn' },
          reuseExistingServer: false,
          timeout: 60_000,
          stdout: 'pipe',
          stderr: 'pipe',
        },
        {
          command: 'pnpm --filter @elzero/web exec next start --port 3000',
          url: `${baseURL}/login`,
          env: env.web,
          reuseExistingServer: false,
          timeout: 120_000,
          stdout: 'pipe',
          stderr: 'pipe',
        },
      ]
    : undefined,
});
