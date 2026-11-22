import { z } from 'zod';

const release = z
  .object({
    id: z.string().uuid(),
    label: z.string().min(1).max(100),
    publishedAt: z.string().datetime({ offset: true }),
  })
  .strict();
const stage = z
  .object({
    key: z.string().min(1).max(100),
    position: z.number().int().positive(),
    titleAr: z.string().min(1).max(300).nullable(),
    titleEn: z.string().min(1).max(300).nullable(),
  })
  .strict();
export const releaseHistoryQuerySchema = z
  .object({ before: z.string().uuid().optional() })
  .strict();
export const releaseComparisonQuerySchema = z
  .object({
    prior: z.string().uuid(),
    current: z.string().uuid(),
  })
  .strict();
export const releaseHistoryResponseSchema = z
  .object({
    current: release.nullable(),
    prior: z.array(release).max(10),
    nextCursor: z.string().uuid().nullable(),
  })
  .strict();
export const releaseComparisonResponseSchema = z
  .object({
    prior: release,
    current: release,
    stages: z
      .object({
        added: z.array(stage).max(400),
        removed: z.array(stage).max(400),
        changed: z
          .array(z.object({ before: stage, after: stage }).strict())
          .max(400),
      })
      .strict(),
    items: z
      .object({
        added: z.number().int().nonnegative(),
        removed: z.number().int().nonnegative(),
        moved: z.number().int().nonnegative(),
        reordered: z.number().int().nonnegative(),
        kindChanged: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();
export type ReleaseHistory = z.infer<typeof releaseHistoryResponseSchema>;
export type ReleaseComparison = z.infer<typeof releaseComparisonResponseSchema>;
