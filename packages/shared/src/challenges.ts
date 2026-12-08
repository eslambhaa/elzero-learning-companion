import { z } from 'zod';
import { localMidnight } from './local-day.js';
import { addDays, localDateTime, resolveTimeZone } from './streak.js';

// Verified weekly and monthly challenges (B028). Definitions live in code; a
// change is a new version with a later effectiveFrom, and the version in
// effect at a period's start applies for that whole period. Progress is read
// from human-verified xp_ledger rows only; browser checks, self-reports and
// lessons never count.
export const challengeSeedSchema = z
  .object({
    key: z
      .string()
      .min(1)
      .max(80)
      .regex(/^[a-z0-9_]+$/),
    kind: z.enum(['weekly', 'monthly']),
    version: z.number().int().positive(),
    xp: z.number().int().positive(),
    // Verified events needed in the period.
    target: z.number().int().positive(),
    effectiveFrom: z.string().date(),
  })
  .strict();
export type ChallengeSeed = z.infer<typeof challengeSeedSchema>;
export type ChallengeKind = ChallengeSeed['kind'];

// Placeholder values: to calibrate before launch (PRD DEC-07).
export const challengeSeeds: readonly ChallengeSeed[] = [
  {
    key: 'weekly_verified_passes',
    kind: 'weekly',
    version: 1,
    xp: 25,
    target: 2,
    effectiveFrom: '2026-01-01',
  },
  {
    key: 'monthly_verified_passes',
    kind: 'monthly',
    version: 1,
    xp: 75,
    target: 6,
    effectiveFrom: '2026-01-01',
  },
].map((seed) => challengeSeedSchema.parse(seed));

export const challengeEventKinds = [
  'assignment_pass',
  'project_accepted',
  'placement_pass',
] as const;

// The learner's week (Saturday 00:00 to next Saturday 00:00) or calendar
// month around now, in their zone (UTC when missing or invalid, like streak).
// end is the exclusive end date.
export function challengePeriod(
  kind: ChallengeKind,
  timeZone: string | null | undefined,
  now: Date,
) {
  const zone = resolveTimeZone(timeZone);
  const today = localDateTime(now, zone).date;
  let start: string;
  let end: string;
  if (kind === 'weekly') {
    // getUTCDay: Saturday is 6, so (day + 1) % 7 days back reaches Saturday.
    const day = new Date(`${today}T00:00:00Z`).getUTCDay();
    start = addDays(today, -((day + 1) % 7));
    end = addDays(start, 7);
  } else {
    start = `${today.slice(0, 8)}01`;
    const next = new Date(`${start}T00:00:00Z`);
    next.setUTCMonth(next.getUTCMonth() + 1);
    end = next.toISOString().slice(0, 10);
  }
  return {
    start,
    end,
    startMs: localMidnight(zone, start),
    endMs: localMidnight(zone, end),
  };
}

// The seed of key in effect on periodStart: the latest effectiveFrom on or
// before it.
export function challengeVersionFor(
  key: string,
  periodStart: string,
  seeds: readonly ChallengeSeed[] = challengeSeeds,
): ChallengeSeed | null {
  let found: ChallengeSeed | null = null;
  for (const seed of seeds)
    if (
      seed.key === key &&
      seed.effectiveFrom <= periodStart &&
      (!found || seed.effectiveFrom > found.effectiveFrom)
    )
      found = seed;
  return found;
}

const date = z.string().date();
export const challengesResponseSchema = z
  .object({
    challenges: z.array(
      z
        .object({
          key: z.string().min(1).max(80),
          kind: z.enum(['weekly', 'monthly']),
          version: z.number().int().positive(),
          xp: z.number().int().positive(),
          periodStart: date,
          // Exclusive.
          periodEnd: date,
          progress: z.number().int().nonnegative(),
          target: z.number().int().positive(),
          completed: z.boolean(),
        })
        .strict(),
    ),
  })
  .strict();
export type ChallengesResponse = z.infer<typeof challengesResponseSchema>;
export type ChallengeStatus = ChallengesResponse['challenges'][number];
