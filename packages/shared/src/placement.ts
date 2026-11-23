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

// The frozen pins and the theory component. Practical grading is pending and
// there is deliberately no overall score or pass/fail here (B026).
export const placementAttemptResponseSchema = z
  .object({
    id: placementAttemptIdSchema,
    stageKey: placementStageKeySchema,
    assessmentRevision: z.number().int().positive(),
    configVersion: z.number().int().positive(),
    theoryScore: z.number().min(0).max(100).nullable(),
    practical: z.literal('pending'),
    startedAt: z.string().datetime(),
    submittedAt: z.string().datetime().nullable(),
  })
  .strict();
export type PlacementAttemptResponse = z.infer<
  typeof placementAttemptResponseSchema
>;
