import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isActiveRoute, isPublicRoute } from './shell-routes';

test('public routes are exact and app routes include nested paths', () => {
  for (const path of ['/', '/login', '/onboarding'])
    assert.equal(isPublicRoute(path), true);
  for (const path of ['/dashboard', '/roadmap/html', '/login/help'])
    assert.equal(isPublicRoute(path), false);
});

test('active navigation respects segment boundaries', () => {
  assert.equal(isActiveRoute('/roadmap/html', '/roadmap'), true);
  assert.equal(isActiveRoute('/roadmap-extra', '/roadmap'), false);
  assert.equal(isActiveRoute('/dashboard', '/'), false);
  assert.equal(isActiveRoute('/', '/'), true);
});
