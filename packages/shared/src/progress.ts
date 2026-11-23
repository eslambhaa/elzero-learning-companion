import { z } from 'zod';

// Server-calculated progress. Counts are exact; percentages are unrounded and
// null when the denominator is 0. The response carries no ids or keys.
const count = z.number().int().nonnegative();
const percent = z.number().min(0).max(100).nullable();

const countSchema = z
  .object({ completed: count, required: count })
  .strict()
  .refine((value) => value.completed <= value.required);

const breakdownSchema = z
  .object({
    completed: count,
    required: count,
    percent,
    lessons: countSchema,
    assignments: countSchema,
    quizzes: countSchema,
  })
  .strict()
  .refine((value) => value.completed <= value.required)
  .refine((value) => (value.percent === null) === (value.required === 0));

const ratioSchema = z
  .object({ completedWeight: count, requiredWeight: count, percent })
  .strict()
  .refine((value) => value.completedWeight <= value.requiredWeight)
  .refine((value) => (value.percent === null) === (value.requiredWeight === 0));

export const progressResponseSchema = z
  .object({
    version: z
      .object({ label: z.string().min(1).max(100) })
      .strict()
      .nullable(),
    completion: z
      .object({ core: breakdownSchema.nullable(), full: breakdownSchema })
      .strict(),
    weighted: z
      .object({
        weightSource: z.literal('default'),
        core: ratioSchema.nullable(),
        full: ratioSchema,
      })
      .strict(),
    stageUnlock: z
      .object({
        total: count,
        unlocked: count,
        percent,
        states: z
          .object({
            completed: count,
            available: count,
            locked: count,
            unknown: count,
          })
          .strict(),
      })
      .strict()
      .refine((value) => value.unlocked <= value.total)
      .refine((value) => (value.percent === null) === (value.total === 0)),
    evidence: z
      .object({
        bySource: z.object({ selfReport: count, githubUrl: count }).strict(),
        byVerification: z
          .object({ unverified: count, verified: count })
          .strict(),
      })
      .strict(),
    unclassifiedStageCount: count,
  })
  .strict();
export type ProgressResponse = z.infer<typeof progressResponseSchema>;
