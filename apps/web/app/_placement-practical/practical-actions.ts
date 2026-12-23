'use server';
import {
  placementAttemptIdSchema,
  placementPracticalSubmitSchema,
} from '@elzero/shared';
import { submitPlacementPractical } from '../api-client';
import type { PracticalSubmitState } from './practical-copy';

// The practical part's one write (issue 117, part 117b). The form binds the attempt
// id; the API checks the learner, the attempt and its state again, and the
// database keeps the first answers only: a repeat after an unknown outcome
// answers 409 (notOpen) and the form reloads the page, which then shows the
// stored state. Nothing is revalidated here: the placement page is dynamic
// and reads with no-store, so the form's router.refresh() is enough.
export async function submitPracticalAction(
  attemptId: unknown,
  answers: unknown,
): Promise<PracticalSubmitState> {
  const id = placementAttemptIdSchema.safeParse(attemptId);
  const body = placementPracticalSubmitSchema.safeParse({ answers });
  if (!id.success || !body.success)
    return { status: 'error', error: 'invalid' };
  const result = await submitPlacementPractical(id.data, body.data);
  if (!result.ok) return { status: 'error', error: result.error };
  return { status: 'sent' };
}
