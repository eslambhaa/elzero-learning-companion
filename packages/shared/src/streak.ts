import { z } from 'zod';
import { timeZoneSchema } from './time-zone.js';

// Daily streak rules (B030). Streak days are attributed by the server only;
// the database function streak_private.record_activity (migration 0020) runs
// the same rule. Change a value only with a new ruleVersion: stored rows keep
// the version they were attributed under.
export const streakConfig = {
  ruleVersion: 1,
  // The earliest qualifying event before this local hour goes to the
  // previous day when that day has no qualifying activity.
  graceHours: 12,
  // Server-verified events only. Timer minutes, video and self-reported or
  // unverified completions never count.
  eligibleKinds: ['task', 'assessment', 'lesson'],
} as const;

export type StreakKind = (typeof streakConfig.eligibleKinds)[number];

// A valid IANA zone name, else UTC. Offset forms such as +03:00 are rejected
// so the API and Postgres (pg_timezone_names) agree. The canonical spelling
// is returned because Intl ignores case and Postgres does not.
export function resolveTimeZone(timeZone: string | null | undefined): string {
  return timeZoneSchema.safeParse(timeZone).success
    ? new Intl.DateTimeFormat('en-US', {
        timeZone: timeZone!,
      }).resolvedOptions().timeZone
    : 'UTC';
}

// Local calendar date (YYYY-MM-DD) and hour of the instant in the zone.
export function localDateTime(occurredAt: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: resolveTimeZone(timeZone),
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
    })
      .formatToParts(occurredAt)
      .map(({ type, value }) => [type, value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
  };
}

// Calendar arithmetic on the date, never on the instant, so 23h and 25h DST
// days do not shift it.
export function addDays(date: string, days: number) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

// Attribution of the earliest event of a local morning. A later event of the
// same morning adds nothing once the earliest one took the grace day (the
// database function returns 'grace' and stores no row), so one morning never
// credits two days.
export function attributeActivity({
  occurredAt,
  timeZone,
  previousDayHasActivity,
}: {
  occurredAt: Date;
  timeZone: string | null | undefined;
  previousDayHasActivity: boolean;
}) {
  const eventTimeZone = resolveTimeZone(timeZone);
  const local = localDateTime(occurredAt, eventTimeZone);
  const grace = local.hour < streakConfig.graceHours && !previousDayHasActivity;
  return {
    attributedDate: grace ? addDays(local.date, -1) : local.date,
    grace,
    eventTimeZone,
  };
}

// Current is the run that ends today or yesterday (today is still open);
// anything older means an uncovered missed day, so current is 0. Longest is
// history and never drops.
export function computeStreak(dates: string[], today: string) {
  const sorted = [...new Set(dates)].sort();
  let longest = 0;
  let run = 0;
  let previous: string | null = null;
  for (const date of sorted) {
    run = previous !== null && addDays(previous, 1) === date ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = date;
  }
  return {
    current: previous !== null && previous >= addDays(today, -1) ? run : 0,
    longest,
    lastAttributedDate: previous,
  };
}

export const streakResponseSchema = z
  .object({
    // null when the streak cannot be computed right now.
    current: z.number().int().min(0).nullable(),
    longest: z.number().int().min(0),
    lastAttributedDate: z.string().date().nullable(),
    ruleVersion: z.number().int().positive(),
  })
  .strict();
export type StreakResponse = z.infer<typeof streakResponseSchema>;
