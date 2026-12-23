import { api, token } from '../support/api';
import { expect, hydrated, signedInAs, test } from '../support/test';

signedInAs('LEARNER_B');

// AC-05: a learner submits a project link that nobody has reviewed: the
// state is Submitted / self-reported, never Passed or Verified, and no
// acceptance XP is awarded.
test('AC-05 a submitted GitHub link is "Submitted, unverified" with no pass and no XP', async ({
  page,
}) => {
  const key = 'css.assignment-01';
  const bearer = await token('LEARNER_B');
  const xpBefore = (await api('/v1/rewards', bearer)).body.balance;

  await page.goto(`/assignments/${key}`);
  await expect(page.getByText('Not submitted yet')).toBeVisible();
  await hydrated(page.locator('form.assignment-form'));
  await page
    .getByLabel('GitHub repository link')
    .fill('https://github.com/example-learner/e2e-ac05');
  await page.getByRole('button', { name: 'Submit link' }).click();
  await expect(
    page.getByText('Your link was saved as an unverified submission.'),
  ).toBeVisible();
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
