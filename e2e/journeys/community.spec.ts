import { statePath } from '../support/env';
import { blockThirdParties, expect, test } from '../support/test';

// AC-22: at 49.9 % Full Track there is no community invitation; at 50 % the
// invitation shows, and nobody is joined automatically. The seed records
// one item short of half the items and half of them rounded up (413 and 414
// of the 827 items, self-reported lessons first).
test('AC-22 no invitation at 49.9 % Full Track, the invitation only at 50 %', async ({
  browser,
}) => {
  for (const [label, invited] of [
    ['BELOW', false],
    ['HALF', true],
  ] as const) {
    const context = await browser.newContext({
      storageState: statePath(label),
    });
    await blockThirdParties(context);
    try {
      const page = await context.newPage();
      await page.goto('/community');
      const invite = page.getByRole('heading', {
        name: 'You are invited to the community',
      });
      const closed = page.getByText('The community is not open yet');
      if (invited) {
        await expect(invite).toBeVisible();
        await expect(closed).toHaveCount(0);
        await expect(
          page.getByRole('button', { name: 'Join the community' }),
        ).toBeVisible();
      } else {
        await expect(closed).toBeVisible();
        await expect(invite).toHaveCount(0);
        await expect(
          page.getByRole('button', { name: 'Join the community' }),
        ).toHaveCount(0);
      }
      // No automatic membership either way.
      await expect(page.getByText('You are a member')).toHaveCount(0);
    } finally {
      await context.close();
    }
  }
});
