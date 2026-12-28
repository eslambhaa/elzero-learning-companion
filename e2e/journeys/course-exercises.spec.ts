import { checksFor, formatFor, taskFor } from '../../packages/shared/src/index';
import { cssAssignmentSolutions } from '../../apps/web/test-fixtures/css-assignment-solutions';
import { jsAssignmentSolutions } from '../../apps/web/test-fixtures/js-assignment-solutions';
import { reactAssignmentSolutions } from '../../apps/web/test-fixtures/react-assignment-solutions';
import { api, token } from '../support/api';
import {
  expect,
  hydrated,
  setPreferences,
  signedInAs,
  test,
} from '../support/test';

// One CSS, one JavaScript (with a page) and one Reactjs assignment, solved
// and submitted on the assignment page itself: the right file is open, a
// wrong answer says what is missing, Run saves nothing, and Submit code
// stores the code and its check as unverified. On a wide screen in English
// and on a phone in Arabic. Every solution of the three courses runs in
// e2e/exercises; here it is the page around them. The learner has the whole
// track open, with link submissions from the seed.
signedInAs('FULL');
test.describe.configure({ mode: 'serial' });

const cases = [
  {
    key: 'css.assignment-09',
    label: 'CSS',
    file: 'style.css',
    code: cssAssignmentSolutions['css.assignment-09']!.css,
  },
  {
    key: 'javascript.assignment-071',
    label: 'JavaScript',
    file: 'script.js',
    code: jsAssignmentSolutions['javascript.assignment-071']!,
  },
  {
    key: 'reactjs.assignment-07',
    label: 'JSX',
    file: 'App.jsx',
    code: reactAssignmentSolutions['reactjs.assignment-07']!,
  },
];

for (const { key, label, file, code } of cases)
  test(`${key}: solved and submitted on the assignment page`, async ({
    page,
  }, testInfo) => {
    const bearer = await token('FULL');
    const before = (await api(`/v1/assignments/${key}`, bearer)).body;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/assignments/${key}`);
    const task = taskFor(key)!;
    await expect(page.locator('.assignment-task-card')).toContainText(
      task.en.slice(0, 40),
    );
    const runner = page.locator('.check-runner');
    await expect(
      runner.getByRole('tab', { name: file, selected: true }),
    ).toBeVisible();
    const field = runner.getByLabel(label, { exact: true });
    await hydrated(field);
    const start = formatFor(key) === 'html-css' ? 'css' : 'script';
    await field.fill(task.starter[start]);

    // The starter is not an answer: what is missing is named.
    const results = runner.locator('.check-runner-results li');
    await runner.getByRole('button', { name: 'Run check' }).click();
    await expect(results).toHaveCount(checksFor(key).length);
    await expect(
      results.getByText('Not met', { exact: true }).first(),
    ).toBeVisible();

    await field.fill(code);
    await runner.getByRole('button', { name: 'Run check' }).click();
    await expect(
      runner.getByText('All checks met · Unverified, not a pass'),
    ).toBeVisible();
    await expect(results.getByText('Not met', { exact: true })).toHaveCount(0);
    await runner.screenshot({ path: testInfo.outputPath(`screen-${key}.png`) });
    expect(
      (await api(`/v1/assignments/${key}`, bearer)).body.latestSubmission?.id,
      'Run stores no submission',
    ).toBe(before.latestSubmission?.id);

    await runner.getByRole('button', { name: 'Submit code' }).click();
    await expect(
      runner.getByText('Your code was saved as an unverified submission.'),
    ).toBeVisible();
    await expect
      .poll(async () => {
        const { body } = await api(`/v1/assignments/${key}`, bearer);
        const { evidenceSource, verificationStatus } =
          body.latestSubmission ?? {};
        return [
          evidenceSource,
          verificationStatus,
          body.results?.check?.status,
        ];
      })
      .toEqual(['code', 'unverified', 'passed']);
  });

test('the solving screen of the three courses on a phone, in Arabic', async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  await setPreferences(context, baseURL!, { locale: 'ar' });
  await page.setViewportSize({ width: 360, height: 780 });
  for (const { key, file, code } of cases) {
    await page.goto(`/assignments/${key}`);
    const runner = page.locator('.check-runner');
    const field = runner.locator('textarea:visible');
    await hydrated(field);
    await field.fill(code);
    await expect(
      runner.getByRole('tab', { name: file, selected: true }),
    ).toBeVisible();
    await runner.getByRole('button', { name: 'تشغيل الفحص' }).click();
    await expect(runner.locator('.check-runner-results li')).toHaveCount(
      checksFor(key).length,
    );
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
      `${key} does not scroll sideways`,
    ).toBeLessThanOrEqual(0);
    await page.screenshot({
      path: testInfo.outputPath(`screen-ar-phone-${key}.png`),
      fullPage: true,
    });
  }
});
