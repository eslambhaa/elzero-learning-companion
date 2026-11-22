import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequestGuard } from './request-guard';

test('only the newest request can update a reopened dialog', async () => {
  const guard = createRequestGuard();
  const shown: string[] = [];
  let resolveOld!: (value: string) => void;
  let resolveNew!: (value: string) => void;
  const apply = async (promise: Promise<string>) => {
    const current = guard.start();
    const result = await promise;
    if (current()) shown.push(result);
  };
  const old = apply(
    new Promise((resolve) => {
      resolveOld = resolve;
    }),
  );
  guard.invalidate();
  const newer = apply(
    new Promise((resolve) => {
      resolveNew = resolve;
    }),
  );
  resolveNew('new session');
  await newer;
  resolveOld('old comparison');
  await old;
  assert.deepEqual(shown, ['new session']);
});

test('newer history or selection invalidates an earlier response', () => {
  const guard = createRequestGuard();
  const first = guard.start();
  const second = guard.start();
  assert.equal(first(), false);
  assert.equal(second(), true);
  guard.invalidate();
  assert.equal(second(), false);
});
