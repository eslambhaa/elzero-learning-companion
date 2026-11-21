import { z } from 'zod';
// Content registry shapes. Limits and enums match the checks in
// packages/database/migrations/0002_content_registry.sql.
export const contentKeySchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+([._-][a-z0-9]+)*$/);
export type ContentKey = z.infer<typeof contentKeySchema>;
export const contentVersionStatusSchema = z.enum([
  'draft',
  'published',
  'archived',
]);
export type ContentVersionStatus = z.infer<typeof contentVersionStatusSchema>;
export const contentItemKindSchema = z.enum([
  'lesson',
  'assignment',
  'project',
  'resource',
]);
export type ContentItemKind = z.infer<typeof contentItemKindSchema>;
export const contentTitleSchema = z.string().min(1).max(300).nullable();
export const contentPositionSchema = z.number().int().positive();
export const contentCountSchema = z.number().int().nonnegative().nullable();
export const hasTitle = (value: {
  titleAr: string | null;
  titleEn: string | null;
}) => value.titleAr !== null || value.titleEn !== null;
export const sourceLinkSchema = z.object({
  url: z
    .string()
    .max(2048)
    .url()
    .refine((value) => value.startsWith('https://'), 'URL must use https'),
  sourceName: z.string().min(1).max(200),
  retrievedOn: z.string().date(),
  attributionNote: z.string().max(2000).nullable(),
});
export type SourceLink = z.infer<typeof sourceLinkSchema>;
export const contentItemSchema = z
  .object({
    id: z.string().uuid(),
    itemKey: contentKeySchema,
    kind: contentItemKindSchema,
    position: contentPositionSchema,
    titleAr: contentTitleSchema,
    titleEn: contentTitleSchema,
    sources: z.array(sourceLinkSchema),
  })
  .refine(hasTitle, 'A title is required');
export type ContentItem = z.infer<typeof contentItemSchema>;
export const stageVersionSchema = z
  .object({
    id: z.string().uuid(),
    stageKey: contentKeySchema,
    position: contentPositionSchema,
    titleAr: contentTitleSchema,
    titleEn: contentTitleSchema,
    items: z.array(contentItemSchema),
  })
  .refine(hasTitle, 'A title is required');
export type StageVersion = z.infer<typeof stageVersionSchema>;
export const contentVersionSchema = z
  .object({
    id: z.string().uuid(),
    trackKey: contentKeySchema,
    label: z.string().min(1).max(100),
    status: contentVersionStatusSchema,
    sourceSnapshot: z.object({
      snapshotOn: z.string().date().nullable(),
      courseCount: contentCountSchema,
      lessonCount: contentCountSchema,
      assignmentCount: contentCountSchema,
    }),
    publishedAt: z.string().datetime().nullable(),
    archivedAt: z.string().datetime().nullable(),
    stages: z.array(stageVersionSchema),
  })
  .refine(
    ({ status, publishedAt, archivedAt }) =>
      status === 'draft'
        ? publishedAt === null && archivedAt === null
        : status === 'published'
          ? publishedAt !== null && archivedAt === null
          : publishedAt !== null && archivedAt !== null,
    'Timestamps do not match the status',
  );
export type ContentVersion = z.infer<typeof contentVersionSchema>;
