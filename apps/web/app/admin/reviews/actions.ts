'use server';

import { manualReviewScoresBodySchema } from '@elzero/shared';
import { revalidatePath } from 'next/cache';
import {
  claimReview,
  finalizeReview,
  saveReviewScores,
  startCheckReview,
} from '../../api-client';
import type { ReviewActionResult } from './[id]/review-view';
import type { QueueActionResult } from './queue-view';

// The grading queue actions (#37, 37b). The API decides the reviewer from
// the session token and the database checks the permission, the claim and
// the state again; these only forward what the reviewer asked for. Claim,
// start and save revalidate nothing: both pages are dynamic and fetch with
// no-store, the view navigates or keeps the returned review itself, and a
// conflict calls router.refresh().
const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 64;

export async function claimReviewAction(
  reviewId: unknown,
): Promise<QueueActionResult> {
  if (!isId(reviewId)) return { ok: false, error: 'review_not_found' };
  const result = await claimReview(reviewId);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, reviewId: result.data.id };
}

export async function startCheckReviewAction(
  jobId: unknown,
): Promise<QueueActionResult> {
  if (!isId(jobId)) return { ok: false, error: 'review_not_found' };
  const result = await startCheckReview(jobId);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, reviewId: result.data.id };
}

export async function saveReviewScoresAction(
  reviewId: unknown,
  body: unknown,
): Promise<ReviewActionResult> {
  const parsed = manualReviewScoresBodySchema.safeParse(body);
  if (!isId(reviewId)) return { ok: false, error: 'review_not_found' };
  if (!parsed.success) return { ok: false, error: 'invalid_request' };
  const result = await saveReviewScores(reviewId, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, review: result.data };
}

export async function finalizeReviewAction(
  reviewId: unknown,
): Promise<ReviewActionResult> {
  if (!isId(reviewId)) return { ok: false, error: 'review_not_found' };
  const result = await finalizeReview(reviewId);
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath('/admin/reviews');
  revalidatePath(`/admin/reviews/${result.data.id}`);
  revalidatePath('/admin/audit');
  return { ok: true, review: result.data };
}
