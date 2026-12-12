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
export const challengeSeeds: readonly ChallengeSeed[] = checkChallengeSeeds(
  [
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
  ].map((seed) => challengeSeedSchema.parse(seed)),
);

// Rejects seed lists that challengeVersionFor would read ambiguously: a key
// changing kind across versions, two versions of a key with the same version
// number or effectiveFrom, or a version that does not grow with effectiveFrom.
// Returns the seeds unchanged.
export function checkChallengeSeeds<T extends readonly ChallengeSeed[]>(
  seeds: T,
): T {
  const byKey = new Map<string, ChallengeSeed[]>();
  for (const seed of seeds) {
    const list = byKey.get(seed.key) ?? [];
    list.push(seed);
    byKey.set(seed.key, list);
  }
  for (const [key, list] of byKey) {
    if (new Set(list.map((seed) => seed.kind)).size > 1)
      throw new Error(`Challenge ${key} changes kind; use a new key.`);
    const sorted = [...list].sort((a, b) =>
      a.effectiveFrom < b.effectiveFrom
        ? -1
        : a.effectiveFrom > b.effectiveFrom
          ? 1
          : 0,
    );
    for (let i = 1; i < sorted.length; i++) {
      const before = sorted[i - 1]!;
      const seed = sorted[i]!;
      if (seed.effectiveFrom === before.effectiveFrom)
        throw new Error(`Challenge ${key} has two versions on one date.`);
      if (seed.version <= before.version)
        throw new Error(`Challenge ${key} versions must grow with the date.`);
    }
  }
  return seeds;
}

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

// The award's source id: the challenge key, the local period start and the
// period's UTC window. The window lets an award in one time zone keep the
// evidence it used from counting again in an overlapping period of another
// zone. A re-award of a period whose earlier awards were reversed (#130)
// appends `#<attempt>` from attempt 2, so its id stays unique without a
// change to the ledger's award-once index.
export function challengeAwardSource(
  key: string,
  period: { start: string; startMs: number; endMs: number },
  attempt = 1,
) {
  if (!Number.isInteger(attempt) || attempt < 1)
    throw new Error('Invalid challenge award attempt.');
  const iso = (ms: number) => new Date(ms).toISOString();
  const base = `${key}:${period.start}:${iso(period.startMs)}/${iso(period.endMs)}`;
  return attempt === 1 ? base : `${base}#${attempt}`;
}

const awardSource =
  /^(\d{4}-\d{2}-\d{2})(?::(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\/(\d{4}-\d{2}-\d{2}T[\d:.]+Z)(?:#([2-9]|[1-9]\d+))?)?$/;

// Reads a challenge award source id of key. window is null when the source
// has no readable window (an id that is only `<key>:<periodStart>`). attempt
// is 1 without a suffix; a `#<n>` suffix (n >= 2, no leading zero) is read
// only after a readable window.
export function parseChallengeAwardSource(key: string, sourceId: string) {
  const prefix = `${key}:`;
  if (!sourceId.startsWith(prefix)) return null;
  const match = awardSource.exec(sourceId.slice(prefix.length));
  if (!match) return null;
  const startMs = match[2] ? Date.parse(match[2]) : NaN;
  const endMs = match[3] ? Date.parse(match[3]) : NaN;
  const window =
    Number.isFinite(startMs) && Number.isFinite(endMs) && startMs < endMs
      ? { startMs, endMs }
      : null;
  if (match[4] && !window) return null;
  return {
    periodStart: match[1]!,
    window,
    attempt: match[4] ? Number(match[4]) : 1,
  };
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
