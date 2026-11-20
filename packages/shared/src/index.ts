import { z } from 'zod';
export const healthResponseSchema = z.object({ status: z.literal('ok') });
export type HealthResponse = z.infer<typeof healthResponseSchema>;
export const problemDetailsSchema = z.object({
  code: z.string(),
  message: z.string(),
  requestId: z.string(),
  details: z.unknown().optional(),
});
export type ProblemDetails = z.infer<typeof problemDetailsSchema>;
export const userIdSchema = z.string().uuid();
export const meResponseSchema = z.object({
  id: userIdSchema,
  profile: z.object({
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  }),
});
export type MeResponse = z.infer<typeof meResponseSchema>;
