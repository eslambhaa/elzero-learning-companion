'use server';

import {
  placementAttemptIdSchema,
  placementReviewFinalizeSchema,
} from '@elzero/shared';
import { revalidatePath } from 'next/cache';
import {
  claimPlacementReview,
  finalizePlacementReview,
  releasePlacementReview,
  type ReviewError,
} from '../../api-client';

// The placement practical review actions (issue 117, part 117b). The API decides the
// reviewer from the session token and the database checks the permission,
// the claim (never the learner's own attempt) and the state again; these
// only forward what the reviewer asked for. The pages are dynamic and read
// with no-store, so only Finalize revalidates the queue.

export type PlacementReviewActionResult<T> =
  { ok: true; data: T } | { ok: false; error: ReviewError };

const attemptOf = (value: unknown) => placementAttemptIdSchema.safeParse(value);

export async function claimPlacementReviewAction(
  attemptId: unknown,
): Promise<PlacementReviewActionResult<{ attemptId: string }>> {
  const id = attemptOf(attemptId);
  if (!id.success) return { ok: false, error: 'review_not_found' };
  const result = await claimPlacementReview(id.data);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, data: { attemptId: id.data.toLowerCase() } };
}

export async function releasePlacementReviewAction(
  attemptId: unknown,
): Promise<
  PlacementReviewActionResult<{ state: 'review_needed' | 'claimed' }>
> {
  const id = attemptOf(attemptId);
  if (!id.success) return { ok: false, error: 'review_not_found' };
  const result = await releasePlacementReview(id.data);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, data: result.data };
}

export async function finalizePlacementReviewAction(
  attemptId: unknown,
  body: unknown,
): Promise<PlacementReviewActionResult<{ verdict: 'pass' | 'fail' }>> {
  const id = attemptOf(attemptId);
  if (!id.success) return { ok: false, error: 'review_not_found' };
  const parsed = placementReviewFinalizeSchema.safeParse(body);
  if (!parsed.success) return { ok: false, error: 'invalid_request' };
  const result = await finalizePlacementReview(id.data, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath('/admin/reviews');
  return { ok: true, data: result.data };
}
