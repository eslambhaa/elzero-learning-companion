import {
  test as base,
  expect,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { account, setting, statePath, type Account } from './env';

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

// Diagnostics (temporary): every server action and RSC request of the test,
// printed with its timings only when the test fails, followed by timed
// probes of the web server, the API and Auth (/user with the context's own
// session), to show which one was slow.
type Seen = {
  at: number;
  kind: string;
  path: string;
  status?: number;
  headersAt?: number;
  doneAt?: number;
  failed?: string;
};
// Runs in every page before its own scripts: records history calls,
// popstate, pageshow, Navigation API navigations, script loads, uncaught
// errors and fetches, with times from the page start (diagnostics).
function pageProbe() {
  const w = window as unknown as { __diag: string[] };
  w.__diag = [];
  const add = (line: string) =>
    w.__diag.push(`+${Math.round(performance.now())} ${line}`);
  for (const name of ['pushState', 'replaceState'] as const) {
    const original = history[name];
    history[name] = function (
      this: History,
      data: unknown,
      unused: string,
      url?: string | URL | null,
    ) {
      const internal =
        !!data && typeof data === 'object' && ('__NA' in data || '_N' in data);
      add(`${name} ${String(url ?? '')} internal=${internal}`);
      return original.call(this, data, unused, url);
    };
  }
  addEventListener('popstate', () => add('popstate'));
  addEventListener('pageshow', (e) => add(`pageshow persisted=${e.persisted}`));
  addEventListener('pagehide', () => add('pagehide'));
  addEventListener('error', (e) => add(`error ${e.message}`));
  addEventListener('unhandledrejection', (e) =>
    add(`rejection ${String(e.reason).slice(0, 200)}`),
  );
  const nav = (window as unknown as { navigation?: EventTarget }).navigation;
  nav?.addEventListener('navigate', (e) => {
    const event = e as Event & {
      navigationType?: string;
      destination?: { url: string };
      info?: unknown;
    };
    add(
      `navigate ${event.navigationType} ${event.destination?.url} info=${String(event.info)}`,
    );
  });
  new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes)
        if (node instanceof HTMLScriptElement && node.src) {
          const name = node.src.split('/').pop();
          add(`script added ${name}`);
          node.addEventListener('load', () => add(`script loaded ${name}`));
          node.addEventListener('error', () => add(`script error ${name}`));
        }
  }).observe(document, { childList: true, subtree: true });
  const originalFetch = window.fetch;
  window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const headers = new Headers(init?.headers);
    const kind = headers.get('next-action')
      ? 'action'
      : headers.get('rsc')
        ? 'rsc'
        : 'fetch';
    add(`${kind} start ${url}`);
    return originalFetch.call(window, input, init).then(
      (res) => {
        add(`${kind} answer ${res.status} ${url}`);
        return res;
      },
      (error: unknown) => {
        add(`${kind} error ${url} ${String(error)}`);
        throw error;
      },
    );
  } as typeof fetch;
}
async function timed(label: string, run: () => Promise<Response>) {
  const start = Date.now();
  try {
    const res = await run();
    await res.text();
    return `${label}: ${res.status} in ${Date.now() - start} ms`;
  } catch (error) {
    return `${label}: ${(error as Error).name} after ${Date.now() - start} ms`;
  }
}
async function probes(context: BrowserContext, baseURL: string) {
  const supabase = setting('E2E_SUPABASE_URL');
  const key = setting('E2E_SUPABASE_PUBLISHABLE_KEY');
  const cookie = (await context.cookies()).find((c) =>
    /^sb-.*-auth-token(\.0)?$/.test(c.name),
  );
  let access: string | undefined;
  try {
    const raw = cookie?.value.startsWith('base64-')
      ? Buffer.from(cookie.value.slice(7), 'base64url').toString('utf8')
      : decodeURIComponent(cookie?.value ?? '');
    access = (JSON.parse(raw) as { access_token?: string }).access_token;
  } catch {
    access = undefined;
  }
  const limit = () => AbortSignal.timeout(10_000);
  return Promise.all([
    timed('web /login', () => fetch(`${baseURL}/login`, { signal: limit() })),
    timed('api /health', () =>
      fetch(`${setting('E2E_API_URL')}/health`, { signal: limit() }),
    ),
    timed('auth /health', () =>
      fetch(`${supabase}/auth/v1/health`, {
        headers: { apikey: key },
        signal: limit(),
      }),
    ),
    access
      ? timed('auth /user (this session)', () =>
          fetch(`${supabase}/auth/v1/user`, {
            headers: { apikey: key, Authorization: `Bearer ${access}` },
            signal: limit(),
          }),
        )
      : Promise.resolve('auth /user: no session cookie'),
  ]);
}

export const test = base.extend({
  context: async ({ context, baseURL }, use, testInfo) => {
    await blockThirdParties(context);
    await context.addInitScript(pageProbe);
    const start = Date.now();
    const seen = new Map<object, Seen>();
    const notes: string[] = [];
    const kindOf = (headers: Record<string, string>) =>
      'next-action' in headers
        ? 'action'
        : headers.rsc === '1'
          ? headers['next-router-prefetch']
            ? 'prefetch'
            : 'rsc'
          : null;
    context.on('request', (r) => {
      const kind = kindOf(r.headers());
      if (kind)
        seen.set(r, {
          at: Date.now() - start,
          kind,
          path: new URL(r.url()).pathname,
        });
    });
    context.on('response', (r) => {
      const entry = seen.get(r.request());
      if (entry) {
        entry.status = r.status();
        entry.headersAt = Date.now() - start;
      }
    });
    context.on('requestfinished', (r) => {
      const entry = seen.get(r);
      if (entry) entry.doneAt = Date.now() - start;
    });
    context.on('requestfailed', (r) => {
      const entry = seen.get(r);
      if (entry) entry.failed = r.failure()?.errorText ?? 'failed';
    });
    context.on('page', (page) => {
      page.on('console', (m) => {
        if (m.type() === 'error')
          notes.push(
            `+${Date.now() - start} console: ${m.text().slice(0, 200)}`,
          );
      });
      page.on('pageerror', (e) =>
        notes.push(
          `+${Date.now() - start} pageerror: ${e.message.slice(0, 200)}`,
        ),
      );
    });
    await use(context);
    if (testInfo.status === testInfo.expectedStatus) return;
    const lines = [...seen.values()].map(
      (s) =>
        `+${s.at} ${s.kind} ${s.path} -> ${s.status ?? '-'} headers +${s.headersAt ?? '-'} done +${s.doneAt ?? (s.failed ? `failed ${s.failed}` : 'never')}`,
    );
    const probed = baseURL ? await probes(context, baseURL) : [];
    for (const page of context.pages()) {
      const inPage = await page
        .evaluate(() => {
          const w = window as unknown as { __diag?: string[] };
          const loaded = new Set(
            performance.getEntriesByType('resource').map((entry) => entry.name),
          );
          const pendingScripts = [
            ...document.querySelectorAll<HTMLScriptElement>('script[src]'),
          ]
            .filter((el) => !loaded.has(el.src))
            .map((el) => `script pending ${el.src.split('/').pop()}`);
          return [
            `at ${location.pathname} ready=${document.readyState} state=${Object.keys(history.state ?? {}).join(',')}`,
            ...(w.__diag ?? []),
            ...pendingScripts,
          ];
        })
        .catch((error: Error) => [`page evaluate failed: ${error.message}`]);
      notes.push(...inPage.map((line) => `page ${line}`));
    }
    console.log(
      [
        `${testInfo.title} (try ${testInfo.retry + 1}, +${Date.now() - start} ms)`,
      ]
        .concat(lines, notes, probed)
        .map((line) => `[diag] ${line}`)
        .join('\n'),
    );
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
