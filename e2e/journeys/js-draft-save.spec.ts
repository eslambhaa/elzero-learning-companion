import { api, token } from '../support/api';
import { expect, hydrated, signedInAs, test } from '../support/test';

// #125 with #126: the script of a JavaScript exercise is saved to the
// learner's account. "Saved to your account" (matched exactly: the
// not-yet-saved status contains the same words) shows only once the account
// answered a save of the typed script, and the API then returns that
// script. The page gets the account draft with its HTML and shows the
// fields only with a submission, so the sync starts as the fields appear:
// edits made before it starts are covered by the unit tests
// (apps/web/app/js-draft-save.test.ts).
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
  // The first save of the typed script (a server action POST) is held until
  // the page has been checked while no save has been answered: the status
  // must not say saved before the account confirms the script.
  const saves: string[] = [];
  let release: (() => Promise<void>) | null = null;
  const held = new Promise<void>((resolve) => {
    void page.route(`**/assignments/**`, async (route) => {
      const request = route.request();
      const body = request.postData() ?? '';
      const isSave =
        request.method() === 'POST' &&
        'next-action' in request.headers() &&
        body.includes(marker);
      if (!isSave) return route.fallback();
      saves.push(body);
      if (release || saves.length > 1) return route.fallback();
      release = () => route.fallback();
      resolve();
    });
  });

  await page.goto(`/assignments/${key}`);
  const runner = page.locator('.check-runner');
  const field = runner.getByLabel('JavaScript', { exact: true });
  await hydrated(field);
  await field.fill(script);
  const saved = runner.getByText('Saved to your account', { exact: true });

  await held;
  await expect(runner.getByText('Saving…', { exact: true })).toBeVisible();
  await expect(saved).toHaveCount(0);
  await release!();

  await expect(saved).toBeVisible({ timeout: 20_000 });
  expect(saves.length, 'a save of the typed script went out').toBeGreaterThan(
    0,
  );

  const read = await api(`/v1/assignments/${key}/draft`, bearer);
  expect(read.status).toBe(200);
  expect(read.body.draft.script).toBe(script);
  expect(read.body.draft.version).toBeGreaterThan(0);
});
