import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewardsConfig, levelForXp, rewardsResponseSchema } from './index.js';

test('rewards-config v1 has the approved XP values and 0 for challenge', () => {
  assert.equal(rewardsConfig.version, 1);
  assert.equal(rewardsConfig.xp.assignment_pass, 20);
  assert.equal(rewardsConfig.xp.project_accepted, 60);
  assert.equal(rewardsConfig.xp.placement_pass, 30);
  assert.equal(rewardsConfig.xp.challenge_verified, 0);
  assert.deepEqual(
    [...rewardsConfig.levels],
    [0, 50, 120, 220, 350, 520, 740, 1000],
  );
});

test('level is derived from the XP sum with nextLevelAt', () => {
  assert.deepEqual(levelForXp(0), { level: 1, nextLevelAt: 50 });
  assert.deepEqual(levelForXp(49), { level: 1, nextLevelAt: 50 });
  assert.deepEqual(levelForXp(50), { level: 2, nextLevelAt: 120 });
  assert.equal(levelForXp(1000).level, 8);
  assert.equal(levelForXp(5000).nextLevelAt, null);
});

test('rewards response schema accepts the contract and rejects extras shape', () => {
  const ok = {
    configVersion: 1,
    balance: 20,
    level: 1,
    nextLevelAt: 50,
    badges: ['first_assignment'],
    ledger: [
      {
        id: crypto.randomUUID(),
        eventKind: 'assignment_pass',
        sourceId: 's',
        entryKind: 'award',
        xp: 20,
        createdAt: new Date().toISOString(),
      },
    ],
  };
  assert.ok(rewardsResponseSchema.safeParse(ok).success);
  assert.ok(!rewardsResponseSchema.safeParse({ ...ok, balance: 'x' }).success);
});
