import { api, token } from '../support/api';
import { expect, hydrated, signedInAs, test } from '../support/test';

// #125 with #126: the script of a JavaScript exercise is saved to the
// learner's account. "Saved to your account" (matched exactly: the
// not-yet-saved status contains the same words) shows only once a save of
// the typed script went out, and the API then returns that script.
// Seeded @example.test learner only.

signedInAs('FULL');

const key = 'javascript.assignment-002';

test('a typed JavaScript draft is saved to the account before the page says so', async ({
  page,
}) => {
  const bearer = await token('FULL');
  const open = await api(`/v1/assignments/${key}`, bearer);
  expect(open.status, `${key} is open to this learner`).toBe(200);
  if (!open.body.latestSubmission) {
    const made = await api('/v1/submissions', bearer, {
      method: 'POST',
      body: {
        assignmentKey: key,
        githubUrl: `https://github.com/example-learner/e2e-${key.replace(/\./g, '-')}`,
      },
    });
    expect([200, 201]).toContain(made.status);
  }

  // A fresh script per attempt, so a retry never reads an earlier one.
  const marker = `e2e_draft_${Date.now()}`;
  const script = `// ${marker}\nfunction sum(a, b) {\n  return a + b;\n}`;
  const saves: string[] = [];
  page.on('request', (request) => {
    const body = request.postData() ?? '';
    if ('next-action' in request.headers() && body.includes(marker))
      saves.push(body);
  });

  await page.goto(`/assignments/${key}`);
  const runner = page.locator('.check-runner');
  const field = runner.getByLabel('JavaScript', { exact: true });
  await hydrated(field);
  await field.fill(script);

  await expect(
    runner.getByText('Saved to your account', { exact: true }),
  ).toBeVisible({ timeout: 20_000 });
  expect(saves.length, 'a save of the typed script went out').toBeGreaterThan(
    0,
  );

  const read = await api(`/v1/assignments/${key}/draft`, bearer);
  expect(read.status).toBe(200);
  expect(read.body.draft.script).toBe(script);
  expect(read.body.draft.version).toBeGreaterThan(0);
});
