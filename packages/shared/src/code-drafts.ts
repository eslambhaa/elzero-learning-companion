import { z } from 'zod';

// A learner's private editor draft for one assignment (#126). A JavaScript
// exercise (#125) adds `script`: a PUT may leave it out (an HTML/CSS editor,
// or an older web build), which keeps the stored script, and a draft without
// one reads back without the key, so the #126 contracts are unchanged. The
// fields may be empty, which clears the draft (the server keeps the emptied
// draft with a new version). The draft is inert text: the API stores and
// returns it, never parses, renders or runs it. PostgreSQL text cannot hold
// NUL, and an unpaired UTF-16 surrogate cannot survive UTF-8, so both are
// rejected here: the stored text would differ from the text sent.
export const CODE_DRAFT_MAX_LENGTH = 50000;
// The largest PostgreSQL integer, the type of the draft version.
export const CODE_DRAFT_MAX_VERSION = 2147483647;
const loneSurrogate =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
// Whether a field can be stored as sent: within the limit, no NUL and no
// unpaired surrogate. The web keeps any other text on the device.
export function codeDraftFieldFits(value: string) {
  return (
    value.length <= CODE_DRAFT_MAX_LENGTH &&
    !value.includes('\u0000') &&
    !loneSurrogate.test(value)
  );
}
export const codeDraftFieldSchema = z
  .string()
  .max(CODE_DRAFT_MAX_LENGTH)
  .refine((value) => !value.includes('\u0000'), 'Text must not contain NUL')
  .refine(
    (value) => !loneSurrogate.test(value),
    'Text must not contain an unpaired surrogate',
  );
// The owner always comes from the verified token, never from the body.
export const codeDraftPutSchema = z
  .object({
    html: codeDraftFieldSchema,
    css: codeDraftFieldSchema,
    script: codeDraftFieldSchema.optional(),
    baseVersion: z.number().int().min(0).max(CODE_DRAFT_MAX_VERSION),
  })
  .strict();
export type CodeDraftPut = z.infer<typeof codeDraftPutSchema>;
export const codeDraftSchema = z
  .object({
    html: codeDraftFieldSchema,
    css: codeDraftFieldSchema,
    script: codeDraftFieldSchema.nullable().optional(),
    version: z.number().int().min(0).max(CODE_DRAFT_MAX_VERSION),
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
