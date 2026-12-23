import { z } from 'zod';
import { contentKeySchema, contentTitleSchema } from './content-registry.js';

const titles = { titleAr: contentTitleSchema, titleEn: contentTitleSchema };
const hasTitle = (value: { titleAr: string | null; titleEn: string | null }) =>
  value.titleAr !== null || value.titleEn !== null;
const lessonNumberSchema = z.number().int().positive();
// An opaque mark of one published lesson item (#187 item 3): 32 lowercase hex,
// derived on the server from the item id, which never leaves the server.
export const lessonInstanceSchema = z.string().regex(/^[0-9a-f]{32}$/);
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
// The API always sends both. A body without them (an API from before #81b,
// during a deploy or an API-only rollback) still parses, as not done, so the
// lesson opens without done marks instead of failing.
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
        completion: lessonSelfReportSchema.nullable().default(null),
        // #187 item 3: the published item this read came from, opaque. The
        // API always sends it; a body without it (an API from before) still
        // parses, and the web then sends no instance with the completion.
        instance: lessonInstanceSchema.optional(),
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
            completed: z.boolean().default(false),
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
