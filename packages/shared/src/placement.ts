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
// Answers and feedback are stored as PostgreSQL text or jsonb, which cannot
// hold NUL, and an unpaired UTF-16 surrogate cannot survive UTF-8, so both
// are refused here as invalid input (the same rule as code-drafts.ts).
const loneSurrogate =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const storableText = (text: z.ZodString) =>
  text
    .refine((value) => !value.includes('\u0000'), 'Text must not contain NUL')
    .refine(
      (value) => !loneSurrogate.test(value),
      'Text must not contain an unpaired surrogate',
    );

// Theory answers only. Each question key appears at most once; the server
// also rejects keys that are not theory questions of the pinned revision.
export const placementSubmitSchema = z
  .object({
    answers: z
      .array(
        z
          .object({
            questionKey: placementQuestionKeySchema,
            answer: storableText(z.string().max(PLACEMENT_ANSWER_MAX_LENGTH)),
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

// The English text of a question written in Arabic (migration 0046). Both texts
// arrive together, so the page changes language without asking again; a
// question with one text only has no such key.
const placementEnglishSchema = z.string().min(1).optional();

// Prompts only: expected answers, rubrics and skill scope never leave the server.
export const placementQuestionsResponseSchema = z
  .object({
    questions: z.array(
      z
        .object({
          questionKey: placementQuestionKeySchema,
          prompt: z.string().min(1),
          promptEn: placementEnglishSchema,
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

// The practical part, reviewed by people (#117, migration 0040). The learner
// sends one plain-text answer per practical question of the pinned revision;
// the answer is stored as text and shown to a reviewer only. The files of a
// project are one text too, and run only in closed frames of the browser of
// the learner or the reviewer (apps/web/app/_placement-project).
export const PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH = 60000;
export const PLACEMENT_PRACTICAL_ANSWERS_MAX = 10;
export const PLACEMENT_REVIEW_FEEDBACK_MAX_LENGTH = 10000;
// Rubric criterion keys use the question key format.
export const placementRubricKeySchema = placementQuestionKeySchema;

export const placementPracticalSubmitSchema = z
  .object({
    answers: z
      .array(
        z
          .object({
            questionKey: placementQuestionKeySchema,
            text: storableText(
              z.string().min(1).max(PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH),
            ),
          })
          .strict(),
      )
      .min(1)
      .max(PLACEMENT_PRACTICAL_ANSWERS_MAX)
      .refine(
        (answers) =>
          new Set(answers.map((answer) => answer.questionKey)).size ===
          answers.length,
        'Duplicate question key',
      ),
  })
  .strict();
export type PlacementPracticalSubmit = z.infer<
  typeof placementPracticalSubmitSchema
>;

export const placementPracticalSubmitResponseSchema = z
  .object({ submitted: z.literal(true) })
  .strict();

// The learner's view: prompts only (never the rubric), whether the answers
// were sent, and the review. A review someone holds still reads
// review_needed, and the reviewer is never named. feedback is set only once
// the review is finalized.
export const placementPracticalResponseSchema = z
  .object({
    questions: z.array(
      z
        .object({
          questionKey: placementQuestionKeySchema,
          prompt: z.string().min(1),
          promptEn: placementEnglishSchema,
        })
        .strict(),
    ),
    submitted: z.boolean(),
    review: z
      .object({
        state: z.enum(['review_needed', 'finalized']),
        dueAt: z.string().datetime(),
        finalizedAt: z.string().datetime().nullable(),
        feedback: z
          .string()
          .max(PLACEMENT_REVIEW_FEEDBACK_MAX_LENGTH)
          .nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type PlacementPracticalResponse = z.infer<
  typeof placementPracticalResponseSchema
>;

// The reviewer's queue: waiting reviews and the caller's own claims. Rows
// name the attempt and stage only, never the learner or the answers.
export const placementReviewQueueSchema = z
  .object({
    reviews: z.array(
      z
        .object({
          attemptId: placementAttemptIdSchema,
          stageKey: placementStageKeySchema,
          state: z.enum(['review_needed', 'claimed']),
          dueAt: z.string().datetime(),
          createdAt: z.string().datetime(),
          claimedByMe: z.boolean(),
        })
        .strict(),
    ),
  })
  .strict();
export type PlacementReviewQueue = z.infer<typeof placementReviewQueueSchema>;

// What the claimer reviews: per practical question the prompt, the rubric
// and the learner's answer (plain text, to be shown as text only).
export const placementReviewDetailSchema = z
  .object({
    attemptId: placementAttemptIdSchema,
    stageKey: placementStageKeySchema,
    dueAt: z.string().datetime(),
    questions: z.array(
      z
        .object({
          questionKey: placementQuestionKeySchema,
          prompt: z.string().min(1),
          promptEn: placementEnglishSchema,
          rubric: z.array(
            z
              .object({
                key: placementRubricKeySchema,
                observation: z.string().min(1),
                observationEn: placementEnglishSchema,
                // How the site can check this criterion by itself: data for
                // the reviewer's page, which only suggests a tick (0047).
                checks: z
                  .array(z.object({ kind: z.string().min(1) }).passthrough())
                  .max(100)
                  .optional(),
                // Set when a part of it needs a person's judgment.
                person: z.string().min(1).optional(),
              })
              .strict(),
          ),
          answer: z.string().min(1).max(PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH),
        })
        .strict(),
    ),
  })
  .strict();
export type PlacementReviewDetail = z.infer<typeof placementReviewDetailSchema>;

// Every criterion of every practical question, met or not met. The server
// checks the keys against the rubric and computes the score.
export const placementReviewFinalizeSchema = z
  .object({
    criteria: z.record(
      placementQuestionKeySchema,
      z.record(placementRubricKeySchema, z.boolean()),
    ),
    feedback: storableText(
      z.string().max(PLACEMENT_REVIEW_FEEDBACK_MAX_LENGTH),
    ).nullable(),
  })
  .strict();
export type PlacementReviewFinalize = z.infer<
  typeof placementReviewFinalizeSchema
>;

export const placementReviewStateResponseSchema = z
  .object({ state: z.enum(['review_needed', 'claimed']) })
  .strict();
export const placementReviewVerdictResponseSchema = z
  .object({ verdict: z.enum(['pass', 'fail']) })
  .strict();
