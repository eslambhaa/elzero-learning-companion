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
export const meResponseSchema = z.object({ id: z.string().uuid() });
export type MeResponse = z.infer<typeof meResponseSchema>;
