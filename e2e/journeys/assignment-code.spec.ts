import { api, token } from '../support/api';
import { statePath, type Account } from '../support/env';
import { expect, hydrated, test } from '../support/test';

// Solving a lesson assignment on the platform (0044): the learner opens an
// HTML assignment, reads our task, writes the solution in the in-app editor,
// runs the checks in the browser (nothing is saved by Run), submits the code
// without a GitHub link and sees it saved as an unverified submission.
// Each attempt signs in as its own learner (both recreated by the seed on
// every run), so a retry starts with no submission. Seeded @example.test
// learners only.
const learners: Account[] = ['CODE_1', 'CODE_2'];
const learnerFor = (retry: number) => {
  const label = learners[retry];
  if (!label)
    throw new Error(
      `the journey has a learner for ${learners.length} attempts`,
    );
  return label;
};
test.use({
  storageState: async ({}, use, testInfo) => {
    await use(statePath(learnerFor(testInfo.retry)));
  },
});

const key = 'html.assignment-01';
// Our reference for our own task 1 (a title, one h1 and a paragraph).
const solution = [
  '<html lang="en">',
  '  <head>',
  '    <title>About me</title>',
  '  </head>',
  '  <body>',
  '    <h1>Hello, I am a learner</h1>',
  '    <p>I am learning HTML on the platform.</p>',
  '  </body>',
  '</html>',
].join('\n');

test('a learner solves an HTML assignment on the platform and submits the code without a GitHub link', async ({
  page,
}, testInfo) => {
  const bearer = await token(learnerFor(testInfo.retry));
  const before = await api(`/v1/assignments/${key}`, bearer);
  expect(before.status, 'the assignment is open to this learner').toBe(200);
  expect(before.body.latestSubmission, 'nothing submitted yet').toBeNull();

  await page.goto(`/assignments/${key}`);
  // The task, our label and what the check looks for.
  const task = page.locator('.assignment-task-card');
  await expect(task.getByRole('heading', { name: 'Your task' })).toBeVisible();
  await expect(task.getByText('Build your first page')).toBeVisible();
  await expect(
    task.getByText(
      "Exercise written by Elzero Learning Companion. It is not Elzero's text.",
    ),
  ).toBeVisible();
  // The original assignment link stays; the GitHub link is folded.
  await expect(
    page.getByRole('link', {
      name: /Original assignment on Elzero Web School/,
    }),
  ).toBeVisible();
  await expect(
    page.getByText('Optional: also send a GitHub link'),
  ).toBeVisible();
  await expect(page.getByLabel('GitHub repository link')).toBeHidden();

  // Two columns and no more: a card without its own grid area would add
  // one and squeeze the task (the group's other assignments once did).
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('.assignment-group-nav')).toBeVisible();
  expect(
    await page
      .locator('.assignment-grid')
      .evaluate(
        (grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      ),
  ).toBe(2);
  if (viewport) await page.setViewportSize(viewport);

  // The editor is open with the starter, before any submission.
  const runner = page.locator('.check-runner');
  const field = runner.getByLabel('HTML', { exact: true });
  await hydrated(field);
  await expect(field).toHaveValue(/Write your solution here/);
  // The starter alone is not a submission.
  await runner.getByRole('button', { name: 'Submit code' }).click();
  await expect(
    runner.getByText('Write your solution in the editor first.'),
  ).toBeVisible();
  expect(
    (await api(`/v1/assignments/${key}`, bearer)).body.latestSubmission,
    'the untouched starter is not stored',
  ).toBeNull();

  // Each file has its tab: one field shows at a time, and nothing typed is
  // lost by switching. The arrow keys move between the tabs.
  const styles = runner.getByLabel('CSS', { exact: true });
  await expect(styles).toBeHidden();
  await runner.getByRole('tab', { name: 'style.css' }).click();
  await styles.fill('h1 { color: teal; }');
  await expect(field).toBeHidden();
  await runner.getByRole('tab', { name: 'style.css' }).press('ArrowLeft');
  await expect(runner.getByRole('tab', { name: 'index.html' })).toBeFocused();
  await expect(field).toBeVisible();
  await expect(styles).toHaveValue('h1 { color: teal; }');

  // A tag left open is not met, though the browser closes it on its own.
  await field.fill(solution.replace('</h1>', ''));
  await runner.getByRole('button', { name: 'Run check' }).click();
  await expect(
    runner.locator('.check-runner-results li', {
      hasText: 'Every tag you open has its closing tag',
    }),
  ).toContainText('Not met');
  await field.fill(solution);

  // Run checks locally and shows the results; it saves nothing.
  await runner.getByRole('button', { name: 'Run check' }).click();
  await expect(
    runner.getByText('All checks met · Unverified, not a pass'),
  ).toBeVisible();
  const results = runner.locator('.check-runner-results li');
  await expect(results).toHaveCount(4);
  await expect(results.getByText('Not met', { exact: true })).toHaveCount(0);
  expect(
    (await api(`/v1/assignments/${key}`, bearer)).body.latestSubmission,
    'Run stores no submission',
  ).toBeNull();

  // The report of the submission's check is lost on the way, once.
  let lost = 0;
  await page.route('**/assignments/**', async (route) => {
    const request = route.request();
    if (
      lost === 0 &&
      request.method() === 'POST' &&
      /"outcome":"passed"/.test(request.postData() ?? '')
    ) {
      lost += 1;
      return route.abort('failed');
    }
    return route.fallback();
  });

  // Submit code saves it as an unverified submission, with no GitHub link.
  await runner.getByRole('button', { name: 'Submit code' }).click();
  await expect(
    runner.getByText('Your code was saved as an unverified submission.'),
  ).toBeVisible();
  await expect(
    page.getByText('Written and submitted on this platform'),
  ).toBeVisible();
  await expect(page.getByText('Submitted, unverified').first()).toBeVisible();
  await expect(page.getByText(/\bPassed\b|\bVerified\b/)).toHaveCount(0);

  const stored = await api(`/v1/assignments/${key}`, bearer);
  expect(stored.status).toBe(200);
  expect(stored.body.latestSubmission).toMatchObject({
    assignmentKey: key,
    status: 'submitted',
    evidenceSource: 'code',
    verificationStatus: 'unverified',
    githubUrl: null,
  });
  // Its check did not finish; with the same code, the button retries it.
  const retry = runner.getByRole('button', { name: 'Retry check' });
  await expect(retry).toBeVisible();
  expect(lost, 'one report was lost').toBe(1);
  expect(
    (await api(`/v1/assignments/${key}`, bearer)).body.results?.check?.status,
  ).not.toBe('passed');
  await retry.click();
  // The check of the code is recorded, as unverified feedback.
  await expect
    .poll(
      async () =>
        (await api(`/v1/assignments/${key}`, bearer)).body.results?.check
          ?.status,
    )
    .toBe('passed');
});
