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

  await page.goto(`/assignments/${key}`);
  await expect(page.getByText('Not submitted yet')).toBeVisible();
  await hydrated(page.locator('form.assignment-form'));
  // On an on-platform task the GitHub link is optional and folded (0044).
  await page.getByText('Optional: also send a GitHub link').click();
  await page
    .getByLabel('GitHub repository link')
    .fill('https://github.com/example-learner/e2e-ac05');
  await page.getByRole('button', { name: 'Submit link' }).click();
  const saved = page.getByText(
    'Your link was saved as an unverified submission.',
  );
  await expect(saved).toBeVisible();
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
