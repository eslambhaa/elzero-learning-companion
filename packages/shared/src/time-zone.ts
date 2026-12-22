import { z } from 'zod';

// IANA zone names start with a letter; this rejects UTC-offset forms such as
// +02:00, which Intl also accepts.
export const timeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((value) => {
    if (!/^[A-Za-z]/.test(value)) return false;
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Invalid time zone');
export type TimeZone = z.infer<typeof timeZoneSchema>;
