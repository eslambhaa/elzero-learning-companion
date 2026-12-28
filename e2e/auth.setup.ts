import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, test as setup } from '@playwright/test';
import { statePath, type Account } from './support/env';
import { blockThirdParties, signInWithForm } from './support/test';

// One saved browser sign-in per seeded learner, made through the local test
// sign-in form, for the journeys that start signed in. The new learner signs
// in inside its own journey (AC-01).
const labels: Account[] = [
  'LEARNER_A',
  'LEARNER_B',
  'BELOW',
  'HALF',
  'FULL',
  'ASSIGN_1',
  'ASSIGN_2',
  'CODE_1',
  'CODE_2',
];

for (const label of labels)
  setup(`sign in ${label}`, async ({ page, context }) => {
    await blockThirdParties(context);
    await signInWithForm(page, label, '/dashboard');
    await expect(page).toHaveURL(/\/dashboard/);
    mkdirSync(dirname(statePath(label)), { recursive: true });
    await context.storageState({ path: statePath(label) });
  });
