import { api, token } from '../support/api';
import { expect, hydrated, signedInAs, test } from '../support/test';

signedInAs('FULL');

// AC-24: the Full Track is complete and the completion event is sent twice:
// one certificate with one unique verification code, downloadable as PDF.
test('AC-24 issuing twice gives one certificate with one verification code', async ({
  page,
}) => {
  await page.goto('/certificate');
  await hydrated(page.locator('form.certificate-form'));
  // A printed name takes letters, spaces and . ' - only (no digits).
  await page.getByLabel('Name to print').fill('Journey Learner');
  await page.getByRole('button', { name: 'Issue certificate' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm and issue' }).click();
  await expect(
    page.getByRole('heading', { name: 'Your certificate' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Download PDF' }),
  ).toBeVisible();

  const bearer = await token('FULL');
  const first = await api('/v1/certificates/me', bearer);
  expect(first.status).toBe(200);
  expect(first.body.state).toBe('issued');
  const code: string = first.body.certificate.verificationCode;
  expect(code).toBeTruthy();

  // The same completion event twice more, at once: each answer is the one
  // certificate that already exists.
  const again = await Promise.all(
    [0, 1].map(() =>
      api('/v1/certificates', bearer, {
        method: 'POST',
        body: { printedName: 'Another Name' },
      }),
    ),
  );
  for (const res of again) {
    expect(res.status).toBe(200);
    expect(res.body.certificate.verificationCode).toBe(code);
  }
  const after = await api('/v1/certificates/me', bearer);
  expect(after.body.certificate.verificationCode).toBe(code);

  // The public verification page knows exactly this code.
  await page.goto(`/certificates/verify/${code}`);
  await expect(page.getByText('Journey Learner').first()).toBeVisible();
});
