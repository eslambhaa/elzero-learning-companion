import { z } from 'zod';
import { gradingLimits } from './grading-limits.js';

// A starter set of generic structure checks, until assignments carry their
// own check definitions. The server stores these labels, never the
// client's text.
export const gradingCheckCriteria = [
  { id: 'has-title', en: 'The page has a title', ar: 'للصفحة عنوان (title)' },
  {
    id: 'has-h1',
    en: 'The page has one h1 heading',
    ar: 'في الصفحة عنوان h1 واحد',
  },
  {
    id: 'html-lang',
    en: 'The html element has a lang attribute',
    ar: 'عنصر html له خاصية lang',
  },
  {
    id: 'img-alt',
    en: 'Every image has alt text',
    ar: 'كل صورة لها نص بديل (alt)',
  },
  {
    id: 'semantic',
    en: 'Uses semantic layout elements',
    ar: 'تستخدم عناصر تخطيط دلالية',
  },
  { id: 'has-css', en: 'The page has CSS rules', ar: 'في الصفحة قواعد CSS' },
] as const;
const criterionIds = new Set<string>(gradingCheckCriteria.map((c) => c.id));

// One per-criterion result of a browser check. Only short text is kept: no
// HTML, code or free-form output is stored.
export const gradingCriterionSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(100)
      .refine((id) => criterionIds.has(id), 'Unknown criterion'),
    label: z.string().min(1).max(300),
    passed: z.boolean(),
  })
  .strict();
export type GradingCriterion = z.infer<typeof gradingCriterionSchema>;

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
  criteria: z.array(gradingCriterionSchema).max(50),
});
export type CheckJob = z.infer<typeof checkJobSchema>;

export const checkJobResponseSchema = z.object({ job: checkJobSchema });
export type CheckJobResponse = z.infer<typeof checkJobResponseSchema>;
