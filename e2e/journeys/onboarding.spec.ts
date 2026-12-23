import { api, token } from '../support/api';
import type { Account } from '../support/env';
import { expect, signInWithForm, test } from '../support/test';

// AC-01: a new learner picks a language and a goal and signs up: the
// preferences are saved, the first step shows, and the interface turns RTL
// (or stays LTR). Each attempt has its own new learner (learner-new and
// learner-new-2, recreated by the seed), so a retry has never finished
// onboarding either.
test.use({ timezoneId: 'Africa/Cairo' });
const learners: Account[] = ['NEW', 'NEW_2'];

test('AC-01 onboarding saves language, goal and zone, shows the first step and switches to RTL', async ({
  page,
}, testInfo) => {
  const learner = learners[testInfo.retry];
  if (!learner)
    throw new Error(`AC-01 has a learner for ${learners.length} attempts`);
  await signInWithForm(page, learner, '/dashboard');
  // Sign-in sends a learner who has not finished onboarding there first.
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

  // Step 1: language, appearance and time zone.
  await page.getByLabel('العربية (RTL)').check();
  await page.locator('#onboarding-time-zone').selectOption('Africa/Cairo');
  await page.getByRole('button', { name: 'Next' }).click();
  // Step 2: daily goals.
  await page.locator('#onboarding-minutes').fill('45');
  await page.locator('#onboarding-tasks').fill('2');
  await page.getByRole('button', { name: 'Next' }).click();
  // Step 3: the one available starting path, then save.
  await expect(
    page.getByRole('heading', { name: 'Fresh start' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Save settings' }).click();

  await expect(
    page.getByRole('status').filter({
      hasText: /Your settings|تم حفظ إعداداتك/,
    }),
  ).toBeVisible();
  // The saved locale applies at once: Arabic, right to left.
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');

  // The server stored exactly what was chosen.
  const saved = await api('/v1/me/preferences', await token(learner));
  expect(saved.status).toBe(200);
  expect(saved.body).toMatchObject({
    locale: 'ar',
    timeZone: 'Africa/Cairo',
    dailyMinutesGoal: 45,
    dailyTasksGoal: 2,
  });
  expect(saved.body.onboardingCompletedAt).not.toBeNull();

  // The first step: the learning roadmap, with the first stage open.
  await page.getByRole('link', { name: 'انتقل إلى خارطة التعلم' }).click();
  await expect(page).toHaveURL(/\/roadmap$/);
  await expect(page.locator('a[href="/roadmap/html"]').first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});
