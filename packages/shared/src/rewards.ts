import { z } from 'zod';

// XP, levels and badges (B027). Placeholder values: to calibrate before
// launch (PRD DEC-07). Change a value only with a new version: stored awards
// keep the version they were awarded under (award_version in xp_ledger).
// Lessons, videos and self-reported or unverified events earn 0 XP and have
// no event kind at all.
export const rewardsConfig = {
  version: 1,
  xp: {
    assignment_pass: 20,
    project_accepted: 60,
    placement_pass: 30,
    // Each challenge carries its own xp and version (challengeSeeds); there
    // is no default, so an award without an explicit xp is rejected.
    challenge_verified: 0,
  },
  // XP needed for level 1, 2, 3, ... (level = index + 1).
  levels: [0, 50, 120, 220, 350, 520, 740, 1000],
} as const;

export type XpEventKind =
  | 'assignment_pass'
  | 'project_accepted'
  | 'placement_pass'
  | 'challenge_verified';

// Badges derive from the ledger and verified stage state; nothing is stored.
// A stage badge id is `stage_complete:<stageKey>`.
export const badgeLabels = {
  first_assignment: { en: 'First assignment passed', ar: 'أول تكليف ناجح' },
  first_project: { en: 'First project accepted', ar: 'أول مشروع مقبول' },
  placement_passed: {
    en: 'Placement passed',
    ar: 'اجتياز اختبار تحديد المستوى',
  },
  stage_complete: {
    en: 'Stage complete: {stage}',
    ar: 'إتمام المرحلة: {stage}',
  },
} as const;

export function levelForXp(xp: number): {
  level: number;
  nextLevelAt: number | null;
} {
  const { levels } = rewardsConfig;
  const reached = levels.filter((at) => xp >= at).length;
  return { level: Math.max(reached, 1), nextLevelAt: levels[reached] ?? null };
}

export const rewardsResponseSchema = z
  .object({
    configVersion: z.number().int().positive(),
    balance: z.number().int(),
    level: z.number().int().positive(),
    nextLevelAt: z.number().int().positive().nullable(),
    badges: z.array(z.string().min(1).max(200)),
    ledger: z.array(
      z
        .object({
          id: z.string().uuid(),
          eventKind: z.string(),
          sourceId: z.string(),
          entryKind: z.enum(['award', 'reversal']),
          xp: z.number().int(),
          createdAt: z.string().datetime(),
        })
        .strict(),
    ),
  })
  .strict();
export type RewardsResponse = z.infer<typeof rewardsResponseSchema>;
