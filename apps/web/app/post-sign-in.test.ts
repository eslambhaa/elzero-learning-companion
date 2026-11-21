import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ApiErrorKind, SavedPreferences } from './api-preferences.ts';
import { postSignInPath } from './post-sign-in.ts';

const empty: SavedPreferences = {
  locale: null,
  theme: null,
  timeZone: null,
  dailyMinutesGoal: null,
  dailyTasksGoal: null,
  onboardingCompletedAt: null,
};
const completed: SavedPreferences = {
  ...empty,
  locale: 'ar',
  onboardingCompletedAt: '2026-11-20T10:00:00.000Z',
};

test('a learner who has not finished onboarding goes to /onboarding', () => {
  const result = { ok: true, data: empty } as const;
  assert.equal(postSignInPath(null, result), '/onboarding');
  assert.equal(postSignInPath('/roadmap', result), '/onboarding');
  assert.equal(
    postSignInPath(null, {
      ok: true,
      data: { ...completed, onboardingCompletedAt: null },
    }),
    '/onboarding',
  );
});
test('a learner who finished onboarding goes to the safe next path', () => {
  const result = { ok: true, data: completed } as const;
  assert.equal(postSignInPath('/roadmap', result), '/roadmap');
  assert.equal(postSignInPath(null, result), '/dashboard');
});
test('any error, including a timeout, goes to the safe next path', () => {
  const kinds: ApiErrorKind[] = [
    'unauthenticated',
    'invalid',
    'unavailable',
    'failed',
  ];
  for (const error of kinds) {
    assert.equal(postSignInPath('/roadmap', { ok: false, error }), '/roadmap');
    assert.equal(postSignInPath(null, { ok: false, error }), '/dashboard');
  }
});
test('an unsafe next path falls back to /dashboard', () => {
  for (const next of ['//evil.com', 'https://evil.com', '/\\evil.com']) {
    assert.equal(
      postSignInPath(next, { ok: true, data: completed }),
      '/dashboard',
    );
    assert.equal(
      postSignInPath(next, { ok: false, error: 'unavailable' }),
      '/dashboard',
    );
  }
});
