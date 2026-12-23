import { api, token } from '../support/api';
import { statePath } from '../support/env';
import { blockThirdParties, expect, signedInAs, test } from '../support/test';

signedInAs('LEARNER_A');
test.describe.configure({ mode: 'serial' });

const lessonState = async (key: string) =>
  api(`/v1/lessons/${key}`, await token('LEARNER_A'));

// AC-03: the player fails or embedding is refused. The browser refuses every
// YouTube request (support/test.ts), so the official player cannot load.
test('AC-03 a refused player shows the message and the official links, and records nothing', async ({
  page,
}) => {
  const before = await api('/v1/progress', await token('LEARNER_A'));
  await page.goto('/learn/html.lesson-01');
  await expect(page.getByText('Video unavailable here')).toBeVisible();
  const watch = page.getByRole('link', { name: /Watch on YouTube/ });
  await expect(watch).toHaveAttribute(
    'href',
    /^https:\/\/www\.youtube\.com\/watch\?list=PLDoPjvoNmBAw_t_XWUFbBX-c9MafPk9ji&index=1$/,
  );
  await expect(
    page.getByRole('link', { name: /Open the lesson on elzero\.org/ }),
  ).toHaveAttribute('href', /^https:\/\/elzero\.org\/courses\/html\//);
  // No watch record and no reward: the lesson stays not completed, and the
  // learner's progress and XP are unchanged.
  const lesson = await lessonState('html.lesson-01');
  expect(lesson.status).toBe(200);
  expect(lesson.body.lesson.completion).toBeNull();
  const after = await api('/v1/progress', await token('LEARNER_A'));
  expect(after.body).toEqual(before.body);
});

// AC-17: the core learning task works with the keyboard alone.
test('AC-17 keyboard only: Tab to "Mark lesson complete", press Enter, see it recorded', async ({
  page,
}) => {
  await page.goto('/learn/html.lesson-02');
  await expect(page.locator('h1')).toBeVisible();
  // The skip link is the first stop and moves focus to the content.
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toHaveAttribute('href', '#main');
  await page.keyboard.press('Enter');
  await expect(page.locator('main#main')).toBeFocused();
  let found = false;
  for (let i = 0; i < 120 && !found; i += 1) {
    await page.keyboard.press('Tab');
    const name = await page.evaluate(
      () => document.activeElement?.textContent ?? '',
    );
    found = name.includes('Mark lesson complete');
  }
  expect(found, 'Tab reaches "Mark lesson complete"').toBe(true);
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: /Marked complete/ }),
  ).toBeVisible();
  await expect(page.locator(':focus')).toHaveText(/Marked complete/);
  const lesson = await lessonState('html.lesson-02');
  expect(lesson.body.lesson.completion).toMatchObject({
    status: 'completed',
    evidenceSource: 'self_report',
    verificationStatus: 'unverified',
  });
});

// AC-12: two conflicting notes, or a lost connection: the save state shows,
// conflict choices are offered, nothing is lost silently.
test('AC-12 notes: offline keeps the draft and saves on reconnect; a second device gets the conflict choices', async ({
  page,
  context,
  browser,
}) => {
  const key = 'html.lesson-03';
  const notes = page.getByLabel('Your notes for this lesson');
  await page.goto(`/learn/${key}`);
  await expect(notes).toBeEditable();

  // Offline: the draft stays on the device, then saves once back online.
  await context.setOffline(true);
  await notes.fill('Written while offline');
  await expect(
    page.getByText('Offline. Your draft is kept on this device.'),
  ).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const read = async () =>
    (await api(`/v1/lessons/${key}/notes`, await token('LEARNER_A'))).body.note;
  expect((await read()).text).toBe('Written while offline');

  // A second device opens the same note, then this device saves first.
  const other = await browser.newContext({
    storageState: statePath('LEARNER_A'),
  });
  await blockThirdParties(other);
  try {
    const second = await other.newPage();
    await second.goto(`/learn/${key}`);
    const secondNotes = second.getByLabel('Your notes for this lesson');
    await expect(secondNotes).toHaveValue('Written while offline');

    await notes.fill('First device edit');
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    expect((await read()).text).toBe('First device edit');

    // The second device's save meets the newer version: both texts are shown
    // and nothing is overwritten until a choice is made.
    await secondNotes.fill('Second device edit');
    await expect(second.getByText('Two versions of this note')).toBeVisible();
    await expect(second.getByText('First device edit')).toBeVisible();
    expect((await read()).text).toBe('First device edit');
    await second.getByRole('button', { name: 'Keep mine' }).click();
    await expect(second.getByText('Saved', { exact: true })).toBeVisible();
    expect((await read()).text).toBe('Second device edit');
  } finally {
    await other.close();
  }
});
