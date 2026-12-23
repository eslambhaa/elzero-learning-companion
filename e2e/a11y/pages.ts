import type { Page } from '@playwright/test';

// The main pages, as a learner sees them. Signed-in pages use learner-a
// (onboarded, a little progress); public pages are opened signed out.
export const signedInPages = [
  '/dashboard',
  '/roadmap',
  '/roadmap/html',
  '/learn/html.lesson-06',
  '/assignments/html.assignment-04',
  '/planner',
  '/progress',
  '/achievements',
  '/community',
  '/profile',
  '/settings',
  '/certificate',
];
export const publicPages = [
  '/',
  '/login',
  '/certificates/verify',
  '/onboarding',
];

export const locales = ['en', 'ar'] as const;
export const themes = ['light', 'dark'] as const;

/** Open a page and wait until it has settled (data loaded, fonts drawn). */
export async function open(page: Page, path: string) {
  const response = await page.goto(path);
  if (!response || response.status() >= 400)
    throw new Error(`${path} answered ${response?.status() ?? 'nothing'}`);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}
