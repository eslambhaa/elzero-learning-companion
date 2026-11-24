import { z } from 'zod';
import { contentKeySchema } from './content-registry.js';

export const placementStageKeySchema = contentKeySchema;
export const placementAttemptIdSchema = z.string().uuid();
// Same format as placement_private.question_revisions.question_key.
export const placementQuestionKeySchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
export const PLACEMENT_ANSWER_MAX_LENGTH = 2000;
export const PLACEMENT_ANSWERS_MAX = 100;

// Theory answers only. Each question key appears at most once; the server
// also rejects keys that are not theory questions of the pinned revision.
export const placementSubmitSchema = z
  .object({
    answers: z
      .array(
        z
          .object({
            questionKey: placementQuestionKeySchema,
            answer: z.string().max(PLACEMENT_ANSWER_MAX_LENGTH),
          })
          .strict(),
      )
      .max(PLACEMENT_ANSWERS_MAX)
      .refine(
        (answers) =>
          new Set(answers.map((answer) => answer.questionKey)).size ===
          answers.length,
        'Duplicate question key',
      ),
  })
  .strict();
export type PlacementSubmit = z.infer<typeof placementSubmitSchema>;

// Prompts only: expected answers, rubrics and skill scope never leave the server.
export const placementQuestionsResponseSchema = z
  .object({
    questions: z.array(
      z
        .object({
          questionKey: placementQuestionKeySchema,
          prompt: z.string().min(1),
        })
        .strict(),
    ),
  })
  .strict();
export type PlacementQuestionsResponse = z.infer<
  typeof placementQuestionsResponseSchema
>;

const placementScoreSchema = z.number().min(0).max(100);

// The frozen pins, the scores and the pinned thresholds. verdict,
// practicalScore and overallScore stay null until a trusted source records a
// verified practical score; the server decides the verdict (B026).
// retryEligibleAt is set only on a failed verdict.
export const placementAttemptResponseSchema = z
  .object({
    id: placementAttemptIdSchema,
    stageKey: placementStageKeySchema,
    assessmentRevision: z.number().int().positive(),
    configVersion: z.number().int().positive(),
    theoryScore: placementScoreSchema.nullable(),
    practicalScore: placementScoreSchema.nullable(),
    overallScore: placementScoreSchema.nullable(),
    verdict: z.enum(['pass', 'fail']).nullable(),
    thresholds: z
      .object({
        overall: placementScoreSchema,
        theory: placementScoreSchema,
        practical: placementScoreSchema,
      })
      .strict(),
    retryEligibleAt: z.string().datetime().nullable(),
    startedAt: z.string().datetime(),
    submittedAt: z.string().datetime().nullable(),
  })
  .strict();
export type PlacementAttemptResponse = z.infer<
  typeof placementAttemptResponseSchema
>;
