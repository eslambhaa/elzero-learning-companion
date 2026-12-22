import { z } from 'zod';
import { adminReasonSchema } from './admin-roles.js';
import { aliasSchema, reportReasons } from './community.js';

// Project showcase and moderation queue (#124). Learners opt in per project;
// only aliases, titles, reviewed GitHub links and dates cross the API. No
// response carries a user, submission (except to its owner) or reporter id.

// The 0011 submission check, repeated as defence in depth.
const githubUrlPattern =
  /^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}(\/[A-Za-z0-9._~!$&()*+,;=:@%-]+)*$/;
const showcaseUrlSchema = z.string().max(500).regex(githubUrlPattern);
const timestamp = z.string().datetime();
const showcaseTitleSchema = z
  .object({ ar: z.string().nullable(), en: z.string().nullable() })
  .strict();

export const showcaseQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});

export const showcaseListResponseSchema = z
  .object({
    items: z.array(
      z
        .object({
          id: z.string().uuid(),
          alias: z.string(),
          title: showcaseTitleSchema,
          url: showcaseUrlSchema,
          publishedAt: timestamp,
          mine: z.boolean(),
        })
        .strict(),
    ),
    hasMore: z.boolean(),
  })
  .strict();
export type ShowcaseListResponse = z.infer<typeof showcaseListResponseSchema>;

export const showcaseEntryStateSchema = z.enum(['visible', 'hidden']);
export const showcaseMineResponseSchema = z
  .object({
    items: z.array(
      z
        .object({
          submissionId: z.string().uuid(),
          title: showcaseTitleSchema,
          reviewedAt: timestamp,
          entry: z
            .object({
              id: z.string().uuid(),
              state: showcaseEntryStateSchema,
              publishedAt: timestamp,
            })
            .strict()
            .nullable(),
          removed: z.boolean(),
        })
        .strict(),
    ),
  })
  .strict();
export type ShowcaseMineResponse = z.infer<typeof showcaseMineResponseSchema>;

export const showcasePublishSchema = z
  .object({ submissionId: z.string().uuid() })
  .strict();
export const showcasePublishResponseSchema = z
  .object({ id: z.string().uuid() })
  .strict();

export const moderationTargetSchema = z.enum(['member', 'showcase_entry']);
export const moderationQueueResponseSchema = z
  .object({
    items: z.array(
      z
        .object({
          reportId: z.string().uuid(),
          createdAt: timestamp,
          target: moderationTargetSchema,
          reason: z.enum(reportReasons),
          details: z.string().nullable(),
          reportedAlias: z.string(),
          currentAlias: z.string().nullable(),
          entry: z
            .object({
              id: z.string().uuid(),
              title: showcaseTitleSchema,
              // Null once the entry is gone (unpublished or removed).
              url: showcaseUrlSchema.nullable(),
              state: z.enum(['visible', 'hidden', 'gone']),
            })
            .strict()
            .nullable(),
          openReports: z.number().int().min(1),
          memberSuspended: z.boolean(),
        })
        .strict(),
    ),
    hasMore: z.boolean(),
  })
  .strict();
export type ModerationQueueResponse = z.infer<
  typeof moderationQueueResponseSchema
>;

export const moderationActions = [
  'dismiss',
  'hide',
  'remove',
  'suspend',
] as const;
export type ModerationAction = (typeof moderationActions)[number];
export const moderationActionSchema = z.object({
  action: z.enum(moderationActions),
  reason: adminReasonSchema,
});
export const moderationActionResponseSchema = z
  .object({ state: z.enum(['actioned', 'dismissed']) })
  .strict();

export const moderationHoldsResponseSchema = z
  .object({
    entries: z.array(
      z
        .object({
          id: z.string().uuid(),
          alias: z.string(),
          title: showcaseTitleSchema,
          since: timestamp,
        })
        .strict(),
    ),
    members: z.array(
      z.object({ alias: z.string(), since: timestamp }).strict(),
    ),
  })
  .strict();
export type ModerationHoldsResponse = z.infer<
  typeof moderationHoldsResponseSchema
>;

export const liftSuspensionSchema = z.object({
  alias: aliasSchema,
  reason: adminReasonSchema,
});
export const restoreEntrySchema = z.object({ reason: adminReasonSchema });
