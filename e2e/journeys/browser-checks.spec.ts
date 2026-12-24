import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { api, token } from '../support/api';
import { root } from '../support/env';
import { expect, signedInAs, test } from '../support/test';

// A one-off browser check of three things the unit tests cannot open in a
// real browser: the JavaScript check (a Web Worker inside the sandboxed check
// frame), the React check and its live preview, and the report-only Content
// Security Policy as `next start` serves it. Local stack and seeded
// @example.test accounts only. Screenshots and the CSP findings go to
// test-results/browser-checks/.

signedInAs('FULL');
test.describe.configure({ mode: 'serial' });

const outDir = join(root, 'test-results', 'browser-checks');
const cspLines: string[] = [];

async function violations(page: Page) {
  const found = await page.evaluate(
    () => (window as unknown as { __csp?: string[] }).__csp ?? [],
  );
  for (const v of found)
    cspLines.push(`${new URL(page.url()).pathname} event: ${v}`);
}

function watchCsp(page: Page) {
  void page.addInitScript(() => {
    const w = window as unknown as { __csp?: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      w.__csp!.push(
        `${e.disposition} ${e.effectiveDirective} blocked=${e.blockedURI} source=${e.sourceFile}:${e.lineNumber}`,
      );
    });
  });
  page.on('console', (m) => {
    const text = m.text();
    if (
      /content security policy|report only|content-security-policy/i.test(text)
    )
      cspLines.push(
        `${new URL(page.url()).pathname} ${m.type()}: ${text.slice(0, 500)}`,
      );
  });
}

async function shot(page: Page, name: string) {
  mkdirSync(outDir, { recursive: true });
  await page.screenshot({ path: join(outDir, `${name}.png`) });
}

async function submitted(key: string, bearer: string) {
  const before = await api(`/v1/assignments/${key}`, bearer);
  console.log(`[check] GET /v1/assignments/${key} -> ${before.status}`);
  expect(before.status, `${key} is open to this learner`).toBe(200);
  if (before.body.latestSubmission) return;
  const made = await api('/v1/submissions', bearer, {
    method: 'POST',
    body: {
      assignmentKey: key,
      githubUrl: `https://github.com/example-learner/e2e-${key.replace(/\./g, '-')}`,
    },
  });
  console.log(`[check] POST /v1/submissions ${key} -> ${made.status}`);
  expect([200, 201]).toContain(made.status);
}

test.beforeAll(() => {
  cspLines.length = 0;
});

test.afterAll(() => {
  mkdirSync(outDir, { recursive: true });
  const text = cspLines.length
    ? cspLines.join('\n')
    : 'no report-only CSP messages';
  writeFileSync(join(outDir, 'csp.txt'), `${text}\n`);
  for (const line of cspLines.length ? cspLines : [text])
    console.log(`[csp] ${line}`);
});

test('the served security headers include the report-only CSP', async ({
  page,
}) => {
  watchCsp(page);
  const res = await page.goto('/');
  const headers = res!.headers();
  const policy = headers['content-security-policy-report-only'];
  console.log(
    `[headers] content-security-policy-report-only: ${policy ?? 'MISSING'}`,
  );
  console.log(
    `[headers] content-security-policy: ${headers['content-security-policy'] ?? 'none'}`,
  );
  for (const name of [
    'strict-transport-security',
    'x-frame-options',
    'referrer-policy',
    'permissions-policy',
    'cross-origin-opener-policy',
    'x-content-type-options',
  ])
    console.log(`[headers] ${name}: ${headers[name] ?? 'MISSING'}`);
  expect(policy).toBeTruthy();
  await page.goto('/dashboard');
  await page.waitForLoadState('networkidle');
  await shot(page, '0-dashboard');
  await violations(page);
});

test('the JavaScript check runs in the browser and meets its criteria', async ({
  page,
}) => {
  watchCsp(page);
  page.on('request', (r) => {
    if ('next-action' in r.headers())
      console.log(
        `[draft] action request: ${(r.postData() ?? '').slice(0, 300)}`,
      );
  });
  const key = 'javascript.assignment-002';
  await submitted(key, await token('FULL'));
  await page.goto(`/assignments/${key}`);
  const runner = page.locator('.check-runner');
  await expect(
    runner.getByRole('heading', { name: 'Automated check' }),
  ).toBeVisible();
  await runner
    .getByLabel('JavaScript', { exact: true })
    .fill('function sum(a, b) {\n  return a + b;\n}\nconsole.log(sum(2, 3));');
  await runner.getByRole('button', { name: /Run check|Retry check/ }).click();
  await expect(
    runner.getByText(/All checks met|Some checks not met|could not finish/),
  ).toBeVisible({ timeout: 45_000 });
  await runner.scrollIntoViewIfNeeded();
  await shot(page, '1-js-check');
  await expect(runner.getByText('Saved to your account')).toBeVisible({
    timeout: 20_000,
  });
  const draft = await api(`/v1/assignments/${key}/draft`, await token('FULL'));
  console.log(
    `[draft] GET draft -> ${draft.status} ${JSON.stringify(draft.body).slice(0, 400)}`,
  );
  expect(draft.status).toBe(200);
  await shot(page, '1b-js-draft-saved');
  await violations(page);
  await expect(runner.getByText('All checks met')).toBeVisible();
});

test('the React check renders the component and meets its criteria', async ({
  page,
}) => {
  watchCsp(page);
  const key = 'reactjs.assignment-05';
  await submitted(key, await token('FULL'));
  await page.goto(`/assignments/${key}`);
  const runner = page.locator('.check-runner');
  await expect(
    runner.getByRole('heading', { name: 'Automated check' }),
  ).toBeVisible();
  await runner
    .getByLabel('JSX', { exact: true })
    .fill(
      'function Greeting({ name }) {\n  return <section><h1>Hello {name}</h1><p>Welcome</p></section>;\n}',
    );
  await runner.getByRole('button', { name: /Run check|Retry check/ }).click();
  await expect(
    runner.getByText(/All checks met|Some checks not met|could not finish/),
  ).toBeVisible({ timeout: 45_000 });
  await shot(page, '2-react-check');
  await expect(runner.getByText('All checks met')).toBeVisible();
  const preview = page.frameLocator('iframe.code-editor-preview-frame');
  await expect(preview.locator('body')).toBeVisible();
  await runner.locator('.code-editor-preview').first().scrollIntoViewIfNeeded();
  await shot(page, '3-react-preview');
  await violations(page);
});
