import {
  test as base,
  expect,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { account, statePath, type Account } from './env';

const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

// Every journey runs against the local stack only: requests to any other
// host (the YouTube player, elzero.org, fonts) are refused in the browser, so
// a run never depends on, or sends anything to, a third party. The lesson
// page's own fallback for a refused player is one of the journeys (AC-03).
export async function blockThirdParties(context: BrowserContext) {
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (localHosts.has(url.hostname)) return route.continue();
    return route.abort('blockedbyclient');
  });
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await blockThirdParties(context);
    await use(context);
  },
});
export { expect };

/** Use a saved sign-in (made by auth.setup.ts) for every test in the file. */
export function signedInAs(label: Account) {
  test.use({ storageState: statePath(label) });
}

/** The shell's own preference cookies (locale, theme, reduced motion). */
export async function setPreferences(
  context: BrowserContext,
  baseURL: string,
  prefs: {
    locale?: 'en' | 'ar';
    theme?: 'light' | 'dark';
    motion?: 'reduce' | 'system';
  },
) {
  const url = new URL(baseURL);
  const cookies = Object.entries({
    'elzero-locale': prefs.locale,
    'elzero-theme': prefs.theme,
    'elzero-motion': prefs.motion,
  }).flatMap(([name, value]) =>
    value === undefined
      ? []
      : [{ name, value: String(value), domain: url.hostname, path: '/' }],
  );
  await context.addCookies(cookies);
}

/**
 * Wait until React has hydrated an element. Before that, a server-rendered
 * form has no handlers: a controlled field typed into keeps its text only in
 * the DOM, and a press can go nowhere. React marks every element it hydrates
 * with its own properties, so their presence is the signal.
 */
export async function hydrated(locator: Locator) {
  await expect
    .poll(() =>
      locator
        .first()
        .evaluate((el) =>
          Object.keys(el).some((key) => key.startsWith('__reactProps$')),
        ),
    )
    .toBe(true);
}

/** The local test sign-in form on /login (local stack only). */
export async function signInWithForm(page: Page, label: Account, next: string) {
  const { email, password } = account(label);
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  const form = page.locator('form.local-sign-in');
  await form.locator('#local-email').fill(email);
  await form.locator('#local-password').fill(password);
  await form.getByRole('button').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}
