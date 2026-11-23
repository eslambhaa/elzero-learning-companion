import { z } from 'zod';

// A private lesson note. The text may be empty, which clears the note.
// PostgreSQL text cannot hold NUL, so it is rejected here.
export const LESSON_NOTE_MAX_LENGTH = 20000;
export const lessonNoteTextSchema = z
  .string()
  .max(LESSON_NOTE_MAX_LENGTH)
  .refine((value) => !value.includes('\u0000'), 'Text must not contain NUL');
// The owner always comes from the verified token, never from the body.
export const lessonNotePutSchema = z
  .object({
    text: lessonNoteTextSchema,
    reviewLater: z.boolean(),
    baseVersion: z.number().int().min(0),
  })
  .strict();
export type LessonNotePut = z.infer<typeof lessonNotePutSchema>;
export const lessonNoteSchema = z
  .object({
    text: lessonNoteTextSchema,
    version: z.number().int().min(0),
    reviewLater: z.boolean(),
    updatedAt: z.string().datetime().nullable(),
  })
  .strict();
export type LessonNote = z.infer<typeof lessonNoteSchema>;
export const lessonNoteResponseSchema = z
  .object({ note: lessonNoteSchema })
  .strict();
export type LessonNoteResponse = z.infer<typeof lessonNoteResponseSchema>;
// The details of a 409 note_conflict: the note the server holds.
export const lessonNoteConflictDetailsSchema = z
  .object({ note: lessonNoteSchema })
  .strict();
