import { z } from 'zod';
import { storedCheckCriterionSchema } from './grading.js';
import {
  manualReviewReasonSchema,
  manualReviewReviewerSchema,
} from './manual-review.js';

// The grading queue for reviewers (#37, 37b): the contracts of
// GET /v1/review-queue, POST /v1/review-queue/checks/:jobId/start and
// GET /v1/review-queue/reviews/:id. No queue row or working view carries the
// learner's user id, the submission id or another reviewer's id; queue rows
// carry no score, feedback or GitHub URL either.

export const queueAssignmentSchema = z
  .object({
    key: z.string().min(1),
    titleAr: z.string().nullable(),
    titleEn: z.string().nullable(),
  })
  .strict();
export type QueueAssignment = z.infer<typeof queueAssignmentSchema>;

export const queueClaimSchema = z.enum(['none', 'self', 'other']);
export type QueueClaim = z.infer<typeof queueClaimSchema>;

export const queueReviewSchema = z
  .object({
    id: z.string().uuid(),
    reason: manualReviewReasonSchema,
    state: z.enum(['review_needed', 'audit']),
    dueAt: z.string().datetime(),
    createdAt: z.string().datetime(),
    claim: queueClaimSchema,
    assignment: queueAssignmentSchema,
  })
  .strict();
export type QueueReview = z.infer<typeof queueReviewSchema>;

export const queueCheckSchema = z
  .object({
    jobId: z.string().uuid(),
    waitingSince: z.string().datetime(),
    attemptCount: z.number().int().min(0),
    assignment: queueAssignmentSchema,
  })
  .strict();
export type QueueCheck = z.infer<typeof queueCheckSchema>;

// Named for the grading queue: habits.ts already exports
// reviewQueueResponseSchema (the spaced-repetition review queue).
export const gradingQueueResponseSchema = z
  .object({
    reviews: z.array(queueReviewSchema),
    reviewsMore: z.boolean(),
    checks: z.array(queueCheckSchema),
    checksMore: z.boolean(),
  })
  .strict();
export type GradingQueueResponse = z.infer<typeof gradingQueueResponseSchema>;

export const reviewRubricCriterionSchema = z
  .object({
    key: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
    maxPoints: z.number().int().min(1).max(100),
    position: z.number().int().positive(),
  })
  .strict();
export type ReviewRubricCriterion = z.infer<typeof reviewRubricCriterionSchema>;

// The reviewer's working view of a review they hold. An appeal carries
// nothing of the original review (question 5).
export const reviewerWorkSchema = z
  .object({
    review: manualReviewReviewerSchema,
    assignment: queueAssignmentSchema
      .extend({
        // A code submission (on-platform task) has no link and carries the
        // learner's code, read-only for the reviewer; a link submission has
        // a link and no code.
        githubUrl: z.string().url().nullable(),
        code: z
          .object({
            html: z.string().max(50000),
            css: z.string().max(50000),
            script: z.string().max(50000),
          })
          .strict()
          .nullable()
          .optional(),
        submittedAt: z.string().datetime(),
      })
      .strict(),
    rubric: z.array(reviewRubricCriterionSchema),
    passThreshold: z.number().int().min(0).max(100),
    check: z
      .object({
        attemptCount: z.number().int().min(0),
        // Stored results: read leniently, see storedCheckCriterionSchema.
        criteria: z.array(storedCheckCriterionSchema),
        // #41 41b: the job's state, given for an assignment_submission
        // review (unverified browser feedback); absent for check_failed.
        status: z.enum(['passed', 'failed', 'needs_review']).optional(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type ReviewerWork = z.infer<typeof reviewerWorkSchema>;
