import { api, token } from '../support/api';
import { statePath, type Account } from '../support/env';
import { expect, hydrated, test } from '../support/test';

// Each attempt signs in as its own learner (both recreated by the seed on
// every run), so a retry starts with no submission: the first attempt's
// saved link can never be what the retry sees.
const learners: Account[] = ['ASSIGN_1', 'ASSIGN_2'];
const learnerFor = (retry: number) => {
  const label = learners[retry];
  if (!label)
    throw new Error(`AC-05 has a learner for ${learners.length} attempts`);
  return label;
};
test.use({
  storageState: async ({}, use, testInfo) => {
    await use(statePath(learnerFor(testInfo.retry)));
  },
});

// AC-05: a learner submits a project link that nobody has reviewed: the
// state is Submitted / self-reported, never Passed or Verified, and no
// acceptance XP is awarded.
test('AC-05 a submitted GitHub link is "Submitted, unverified" with no pass and no XP', async ({
  page,
}, testInfo) => {
  const key = 'html.assignment-01';
  const bearer = await token(learnerFor(testInfo.retry));
  const xpBefore = (await api('/v1/rewards', bearer)).body.balance;
  const before = await api(`/v1/assignments/${key}`, bearer);
  expect(before.status, 'the assignment is open to this learner').toBe(200);
  expect(before.body.latestSubmission, 'nothing submitted yet').toBeNull();

  // Diagnostics (temporary): when the action request and its response
  // happen, relative to the press.
  let t0 = Date.now();
  const log = (line: string) =>
    console.log(`[AC-05 +${Date.now() - t0} ms] ${line}`);
  const isAction = (headers: Record<string, string>) =>
    'next-action' in headers;
  page.on('request', (r) => {
    if (isAction(r.headers())) log(`action request ${r.method()}`);
  });
  page.on('response', (r) => {
    if (isAction(r.request().headers()))
      log(`action response ${r.status()} ${r.headers()['content-type']}`);
  });
  page.on('requestfinished', (r) => {
    if (isAction(r.headers())) log('action response body finished');
  });
  page.on('requestfailed', (r) => {
    const url = new URL(r.url());
    if (['localhost', '127.0.0.1'].includes(url.hostname))
      log(`request failed ${url.pathname} ${r.failure()?.errorText}`);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning')
      log(`console ${m.type()}: ${m.text().slice(0, 300)}`);
  });
  page.on('pageerror', (e) => log(`pageerror: ${e.message.slice(0, 300)}`));

  await page.goto(`/assignments/${key}`);
  await expect(page.getByText('Not submitted yet')).toBeVisible();
  await hydrated(page.locator('form.assignment-form'));
  await page
    .getByLabel('GitHub repository link')
    .fill('https://github.com/example-learner/e2e-ac05');
  t0 = Date.now();
  log('press');
  await page.getByRole('button', { name: 'Submit link' }).click();
  const saved = page.getByText(
    'Your link was saved as an unverified submission.',
  );
  try {
    await expect(saved).toBeVisible();
    log('outcome shown');
  } catch (error) {
    const late = await api(`/v1/assignments/${key}`, bearer);
    const at = late.body?.latestSubmission?.submittedAt;
    log(`stored: ${at ? `${Date.parse(at) - t0} ms after the press` : 'no'}`);
    await saved
      .waitFor({ timeout: 25_000 })
      .then(() => log('outcome shown late'))
      .catch(() => log('outcome still not shown'));
    throw error;
  }
  await expect(page.getByText('Submitted, unverified').first()).toBeVisible();
  await expect(page.getByText(/\bPassed\b|\bVerified\b/)).toHaveCount(0);

  const stored = await api(`/v1/assignments/${key}`, bearer);
  expect(stored.status).toBe(200);
  expect(stored.body.latestSubmission).toMatchObject({
    assignmentKey: key,
    status: 'submitted',
    evidenceSource: 'github_url',
    verificationStatus: 'unverified',
    githubUrl: 'https://github.com/example-learner/e2e-ac05',
  });
  expect((await api('/v1/rewards', bearer)).body.balance).toBe(xpBefore);
});
