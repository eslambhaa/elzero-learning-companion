import { z } from 'zod';
import { gradingLimits } from './grading-limits.js';
import {
  checkCriterionById,
  criterionIdPattern,
  genericCheckCriteria,
} from './assignment-checks.js';

// The generic structure checks of #20, as id and labels. Each assignment
// can have its own criteria (./assignment-checks.ts); the server stores the
// catalog labels, never the client's text.
export const gradingCheckCriteria: readonly {
  id: string;
  en: string;
  ar: string;
}[] = genericCheckCriteria.map(({ id, en, ar }) => ({ id, en, ar }));

// One per-criterion result of a browser check. Only short text is kept: no
// HTML, code or free-form output is stored.
export const gradingCriterionSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(100)
      .refine(
        (id) => checkCriterionById(id) !== undefined,
        'Unknown criterion',
      ),
    label: z.string().min(1).max(300),
    passed: z.boolean(),
  })
  .strict();
export type GradingCriterion = z.infer<typeof gradingCriterionSchema>;

// A criterion result as stored on a check job and read back. Same shape as
// gradingCriterionSchema but without the catalog check: a stored id may have
// left the catalog since (ids are append-only, see ./assignment-checks.ts),
// and reading that job must not fail. Only new reports are checked.
export const storedCheckCriterionSchema = z
  .object({
    id: z.string().min(1).max(100).regex(criterionIdPattern),
    label: z.string().min(1).max(300),
    passed: z.boolean(),
  })
  .strict();
export type StoredCheckCriterion = z.infer<typeof storedCheckCriterionSchema>;

// What the learner's browser reports about a check run. needs_review and
// error_retryable are decided by the database, never by the client.
export const gradingReportSchema = z
  .object({
    outcome: z.enum(['running', 'passed', 'failed', 'error']),
    criteria: z.array(gradingCriterionSchema).max(50).optional(),
  })
  .strict();
export type GradingReport = z.infer<typeof gradingReportSchema>;

export const checkJobCreateSchema = z
  .object({
    submissionId: z.string().uuid(),
    // Size of the HTML/CSS the browser will check, in bytes.
    contentBytes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  })
  .strict();
export type CheckJobCreate = z.infer<typeof checkJobCreateSchema>;

// The learner sees error_retryable as pending. A browser result is feedback
// only: it is never verified and never unlocks a stage.
export const checkJobStatusSchema = z.enum([
  'queued',
  'running',
  'passed',
  'failed',
  'needs_review',
  'pending',
]);
export type CheckJobStatus = z.infer<typeof checkJobStatusSchema>;

export const checkJobSchema = z.object({
  id: z.string().uuid(),
  submissionId: z.string().uuid(),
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
});
export type CheckJob = z.infer<typeof checkJobSchema>;

export const checkJobResponseSchema = z.object({ job: checkJobSchema });
export type CheckJobResponse = z.infer<typeof checkJobResponseSchema>;
