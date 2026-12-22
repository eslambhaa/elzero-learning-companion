import { z } from 'zod';
import { contentKeySchema, contentTitleSchema } from './content-registry.js';

const titles = { titleAr: contentTitleSchema, titleEn: contentTitleSchema };
const hasTitle = (value: { titleAr: string | null; titleEn: string | null }) =>
  value.titleAr !== null || value.titleEn !== null;
const lessonNumberSchema = z.number().int().positive();
// The learner's own completion of a lesson: always a self-report that nobody
// verified. The lesson read and the completion write share it.
export const lessonSelfReportSchema = z
  .object({
    status: z.literal('completed'),
    evidenceSource: z.literal('self_report'),
    verificationStatus: z.literal('unverified'),
    completedAt: z.string().datetime(),
  })
  .strict();
export type LessonSelfReport = z.infer<typeof lessonSelfReportSchema>;
// Item, stage and version ids are deliberately not part of this response.
// completion and completed are the caller's own, in the published version.
export const lessonResponseSchema = z
  .object({
    lesson: z
      .object({
        key: contentKeySchema,
        number: lessonNumberSchema,
        ...titles,
        sourceUrl: z
          .string()
          .max(2048)
          .url()
          .refine((value) => value.startsWith('https://'), 'URL must use https')
          .nullable(),
        completion: lessonSelfReportSchema.nullable(),
      })
      .strict()
      .refine(hasTitle),
    course: z
      .object({ key: contentKeySchema, ...titles })
      .strict()
      .refine(hasTitle),
    video: z
      .object({
        playlistId: z.string().regex(/^[A-Za-z0-9_-]{10,64}$/),
        index: z.number().int().positive(),
      })
      .strict()
      .nullable(),
    outline: z
      .array(
        z
          .object({
            key: contentKeySchema,
            number: lessonNumberSchema,
            ...titles,
            completed: z.boolean(),
          })
          .strict()
          .refine(hasTitle),
      )
      .min(1)
      .max(1000),
    previousKey: contentKeySchema.nullable(),
    nextKey: contentKeySchema.nullable(),
  })
  .strict();
export type LessonResponse = z.infer<typeof lessonResponseSchema>;
