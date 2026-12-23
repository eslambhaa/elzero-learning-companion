import { z } from 'zod';
import { assignmentCheckCatalog } from './assignment-checks.js';
import { checkJobStatusSchema, storedCheckCriterionSchema } from './grading.js';
import { gradingLimits } from './grading-limits.js';
import { manualReviewLearnerSchema } from './manual-review.js';

// #41 part 41b: the learner's results on the assignment page and the one rule
// that decides which assignments have a browser check.

/**
 * Whether an assignment has a browser check: the HTML and CSS courses (the
 * generic criteria), or a key with its own catalog definition, whatever its
 * format (html-css, js with #125 125a, react with 125b). The page shows the
 * check runner by this rule and the API refuses a check job by it.
 */
export function browserCheckOffered(
  courseKey: string,
  assignmentKey: string,
): boolean {
  return (
    courseKey === 'html' ||
    courseKey === 'css' ||
    assignmentCheckCatalog.definitions.some(
      (definition) => definition.assignmentKey === assignmentKey,
    )
  );
}

// The learner's newest browser check of their latest submission. It is
// feedback from their own browser: never verified, never a pass.
export const assignmentCheckResultSchema = z
  .object({
    status: checkJobStatusSchema,
    attemptCount: z
      .number()
      .int()
      .min(0)
      .max(gradingLimits.maxRetries + 1),
    resultSource: z.literal('browser'),
    verificationStatus: z.literal('unverified'),
    verified: z.literal(false),
    criteria: z.array(storedCheckCriterionSchema).max(50),
    checkedAt: z.string().datetime(),
  })
  .strict();
export type AssignmentCheckResult = z.infer<typeof assignmentCheckResultSchema>;

// The learner's view of their newest review of this assignment, without
// its ids: state only until it is finalized, never the reviewer.
export const assignmentReviewResultSchema = manualReviewLearnerSchema
  .omit({ id: true, originalReviewId: true })
  .strict();
export type AssignmentReviewResult = z.infer<
  typeof assignmentReviewResultSchema
>;

// The results on GET /v1/assignments/:id, for the learner's latest
// submission. No id: the submission id stays the answer's only one.
export const assignmentResultsSchema = z
  .object({
    check: assignmentCheckResultSchema.nullable(),
    review: assignmentReviewResultSchema.nullable(),
  })
  .strict();
export type AssignmentResults = z.infer<typeof assignmentResultsSchema>;
