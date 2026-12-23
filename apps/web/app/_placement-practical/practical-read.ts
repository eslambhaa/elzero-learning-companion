import type { PlacementPracticalResponse } from '@elzero/shared';
import { getPlacementPractical, type PlacementReadResult } from '../api-client';

/**
 * The placement page's practical read (issue 117, part 117b), run in the page's one
 * Promise.all beside the attempt and its theory questions. Kept here, with
 * the rest of the practical part, so app/placement keeps the 83b reads.
 * Someone else's attempt reads as not found, which the view shows as no
 * practical part.
 */
export function readPractical(
  attemptId: string,
): Promise<PlacementReadResult<PlacementPracticalResponse>> {
  return getPlacementPractical(attemptId);
}
