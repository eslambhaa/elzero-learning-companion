import { z } from 'zod';

// Focus timer rules. Study time is an estimate: it is never evidence of
// learning and never grants XP. Change a value only with a new version.
export const studyTimerConfig = {
  version: 1,
  // Counted time per session stops at 4 hours.
  maxSessionSeconds: 4 * 3600,
  // A hidden page keeps counting for this long, then the session pauses.
  hiddenGraceSeconds: 60,
} as const;

export type StudyInterval = { startMs: number; endMs: number };

// Seconds covered by the union of the intervals, so overlapping sessions
// (two tabs or devices) count once. Empty or reversed intervals count 0.
export function unionIntervalSeconds(intervals: StudyInterval[]): number {
  const sorted = intervals
    .filter(({ startMs, endMs }) => endMs > startMs)
    .sort((a, b) => a.startMs - b.startMs);
  let totalMs = 0;
  let current: StudyInterval | null = null;
  for (const interval of sorted) {
    if (current && interval.startMs <= current.endMs) {
      current.endMs = Math.max(current.endMs, interval.endMs);
      continue;
    }
    if (current) totalMs += current.endMs - current.startMs;
    current = { ...interval };
  }
  if (current) totalMs += current.endMs - current.startMs;
  return Math.floor(totalMs / 1000);
}

// Counted seconds for elapsed running time, of which the last hiddenForSeconds
// were on a hidden page: hidden time counts only up to the grace, and the
// total is capped at the maximum session length.
export function countedSessionSeconds({
  elapsedSeconds,
  hiddenForSeconds,
}: {
  elapsedSeconds: number;
  hiddenForSeconds: number | null;
}): number {
  const hidden = Math.min(Math.max(hiddenForSeconds ?? 0, 0), elapsedSeconds);
  const counted =
    elapsedSeconds -
    hidden +
    Math.min(hidden, studyTimerConfig.hiddenGraceSeconds);
  return Math.min(Math.max(counted, 0), studyTimerConfig.maxSessionSeconds);
}

export const studySessionStates = ['running', 'paused', 'ended'] as const;
export type StudySessionState = (typeof studySessionStates)[number];

// Only an action is accepted; every time comes from the server clock.
export const studySessionActionSchema = z
  .object({ action: z.enum(['pause', 'resume', 'end', 'hide', 'auto_pause']) })
  .strict();
export type StudySessionAction = z.infer<
  typeof studySessionActionSchema
>['action'];

export const studySessionSchema = z
  .object({
    id: z.string().uuid(),
    state: z.enum(studySessionStates),
    startedAt: z.string().datetime(),
    endedAt: z.string().datetime().nullable(),
    // Counted seconds up to the last pause.
    accumulatedSeconds: z
      .number()
      .int()
      .min(0)
      .max(studyTimerConfig.maxSessionSeconds),
    // Start of the current running stretch, or null when not running.
    runningSince: z.string().datetime().nullable(),
  })
  .strict();
export type StudySession = z.infer<typeof studySessionSchema>;
export const studySessionResponseSchema = z
  .object({ session: studySessionSchema })
  .strict();
export type StudySessionResponse = z.infer<typeof studySessionResponseSchema>;

const goal = z.number().int().positive().nullable();
export const studyTodayResponseSchema = z
  .object({
    date: z.string().date(),
    timeZone: z.string().min(1).max(64),
    minutes: z.number().int().min(0),
    tasks: z.number().int().min(0),
    minutesGoal: goal,
    tasksGoal: goal,
    // Share of the learner's local day already passed, for pro-rata targets.
    dayFraction: z.number().min(0).max(1),
    session: studySessionSchema.nullable(),
  })
  .strict();
export type StudyTodayResponse = z.infer<typeof studyTodayResponseSchema>;
