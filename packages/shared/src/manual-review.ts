import { z } from 'zod';

// Manual rubric review (B021). Reviews are done by people only, never by AI.
// Migration 0017 seeds the same rubric v1 and threshold; change a value only
// with a new rubric or config version.
export const manualReviewConfig = {
  version: 1,
  passThreshold: 70,
  // A target only; nothing enforces it.
  dueHours: 72,
  rubricV1: [
    { key: 'correctness', maxPoints: 40 },
    { key: 'structure_semantics', maxPoints: 25 },
    { key: 'styling_responsive', maxPoints: 20 },
    { key: 'code_quality', maxPoints: 15 },
  ],
} as const;

export const manualReviewStateSchema = z.enum([
  'review_needed',
  'audit',
  'finalized',
]);
export const manualReviewReasonSchema = z.enum([
  'project_submission',
  'check_failed',
  'appeal',
  'assignment_submission',
]);

// Criterion key -> whole points. The database checks keys and ranges against
// the rubric version pinned on the review.
export const manualReviewScoresSchema = z.record(
  z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  z.number().int().min(0).max(100),
);
export const manualReviewScoresBodySchema = z
  .object({
    scores: manualReviewScoresSchema,
    feedback: z.string().max(10000),
  })
  .strict();
export type ManualReviewScoresBody = z.infer<
  typeof manualReviewScoresBodySchema
>;

// The learner's view: only the state until the review is finalized.
export const manualReviewLearnerSchema = z
  .object({
    id: z.string().uuid(),
    reason: manualReviewReasonSchema,
    state: manualReviewStateSchema,
    dueAt: z.string().datetime(),
    createdAt: z.string().datetime(),
    originalReviewId: z.string().uuid().nullable(),
    finalizedAt: z.string().datetime().optional(),
    total: z.number().int().optional(),
    verdict: z.enum(['pass', 'fail']).optional(),
    scores: manualReviewScoresSchema.optional(),
    feedback: z.string().optional(),
  })
  .strict();
export type ManualReviewLearnerView = z.infer<typeof manualReviewLearnerSchema>;

// The assigned reviewer's view of the review they work on.
export const manualReviewReviewerSchema = z
  .object({
    id: z.string().uuid(),
    reason: manualReviewReasonSchema,
    state: manualReviewStateSchema,
    dueAt: z.string().datetime(),
    createdAt: z.string().datetime(),
    originalReviewId: z.string().uuid().nullable(),
    reviewerId: z.string().uuid().nullable(),
    scores: manualReviewScoresSchema.nullable(),
    feedback: z.string().nullable(),
    total: z.number().int().nullable(),
    verdict: z.enum(['pass', 'fail']).nullable(),
    finalizedAt: z.string().datetime().nullable(),
  })
  .strict();
export type ManualReviewReviewerView = z.infer<
  typeof manualReviewReviewerSchema
>;
