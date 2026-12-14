import { z } from 'zod';

// A learner's private HTML/CSS editor draft for one assignment (#126). Both
// fields may be empty, which clears the draft. The draft is inert text: the
// API stores and returns it, never parses, renders or runs it. PostgreSQL
// text cannot hold NUL, so it is rejected here.
export const CODE_DRAFT_MAX_LENGTH = 50000;
export const codeDraftFieldSchema = z
  .string()
  .max(CODE_DRAFT_MAX_LENGTH)
  .refine((value) => !value.includes('\u0000'), 'Text must not contain NUL');
// The owner always comes from the verified token, never from the body.
export const codeDraftPutSchema = z
  .object({
    html: codeDraftFieldSchema,
    css: codeDraftFieldSchema,
    baseVersion: z.number().int().min(0),
  })
  .strict();
export type CodeDraftPut = z.infer<typeof codeDraftPutSchema>;
export const codeDraftSchema = z
  .object({
    html: codeDraftFieldSchema,
    css: codeDraftFieldSchema,
    version: z.number().int().min(0),
    updatedAt: z.string().datetime().nullable(),
  })
  .strict();
export type CodeDraft = z.infer<typeof codeDraftSchema>;
export const codeDraftResponseSchema = z
  .object({ draft: codeDraftSchema })
  .strict();
export type CodeDraftResponse = z.infer<typeof codeDraftResponseSchema>;
// The details of a 409 draft_conflict: the draft the server holds.
export const codeDraftConflictDetailsSchema = z
  .object({ draft: codeDraftSchema })
  .strict();
