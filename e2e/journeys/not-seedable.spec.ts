import { test } from '../support/test';

// Journeys from the #40 spec that cannot run on a local stack yet, because
// the product has no way to create the state they start from. They are
// marked fixme (reported, never counted as passes); the reason is the
// annotation. Each one becomes a real test when that state can be seeded
// through the product.

const lockedStage =
  'No stage can be locked locally: the importer only accepts pending prerequisite edges (prerequisiteGraphSchema allows status "pending" only), no product path writes reviewed stage_prerequisite_rules, and published content rows are immutable (content_rows_guard). Every stage reads "unknown" access.';
const placement =
  'No placement test can be taken locally: there is no import or admin path for placement assessments and question revisions (placement_private), and the HTML placement blueprint is pending owner review (#117). Every stage quiz reads "not available".';

test.fixme(
  'AC-02 a locked next stage opened by direct link shows the preview and unlock rules, and nothing in it can be completed',
  { annotation: { type: 'not seedable', description: lockedStage } },
  async () => {},
);

test.fixme(
  'AC-18 a failed placement retried after 23 hours waits with the eligible time; after 24 hours a new attempt is allowed',
  { annotation: { type: 'not seedable', description: placement } },
  async () => {},
);

test.fixme(
  'AC-19 placement total 85 with theory 55 fails and unlocks nothing',
  { annotation: { type: 'not seedable', description: placement } },
  async () => {},
);

test.fixme(
  'AC-20 a placement practical waiting for review stays pending: no unlock, nothing verified',
  { annotation: { type: 'not seedable', description: placement } },
  async () => {},
);
