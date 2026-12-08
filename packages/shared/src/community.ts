import { z } from 'zod';

// Community gate and pseudonym rules (B033). Change a value only with a new
// version. The 50% threshold is repeated in community_private.join
// (migration 0022); keep both equal.
export const communityConfig = {
  version: 1,
  joinThresholdPct: 50,
} as const;

export const reservedAliases: readonly string[] = [
  'admin',
  'administrator',
  'elzero',
  'elzero_web_school',
  'elzeroweb',
  'support',
  'moderator',
  'mod',
  'official',
  'system',
  'null',
  'undefined',
  'root',
  'staff',
  'team',
  'help',
  'anonymous',
];

// 3-20 characters, a-z, 0-9 and _, starting with a letter. Input is
// lowercased first, so uniqueness is case-insensitive. Arabic is not allowed yet.
export const aliasSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9_]{2,19}$/);

const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

export type AliasCheck =
  | { ok: true; alias: string }
  | { ok: false; reason: 'format' | 'reserved' | 'identity' };

// Server-side rule: an alias must not be reserved or reveal the learner's
// email local-part or a Google/GitHub name.
export function checkAlias(
  value: string,
  identity: { email?: string | null; names?: readonly string[] },
): AliasCheck {
  const parsed = aliasSchema.safeParse(value);
  if (!parsed.success) return { ok: false, reason: 'format' };
  const alias = parsed.data;
  if (reservedAliases.includes(alias)) return { ok: false, reason: 'reserved' };
  const own = [identity.email?.split('@')[0] ?? '', ...(identity.names ?? [])]
    .map(plain)
    .filter(Boolean);
  if (own.includes(plain(alias))) return { ok: false, reason: 'identity' };
  return { ok: true, alias };
}

// Opt-in and alias are two explicit learner actions; the client sends both
// together. Unknown keys such as a client percent are ignored.
export const communityJoinSchema = z.object({
  consent: z.literal(true),
  alias: z.string().max(100),
});
export const communityAliasSchema = z.object({ alias: z.string().max(100) });

// invitation_eligible is present only when the server Full Track >= 50%.
export const communityStatusSchema = z.object({
  joined: z.boolean(),
  alias: z.string().optional(),
  invitation_eligible: z.literal(true).optional(),
});
export type CommunityStatus = z.infer<typeof communityStatusSchema>;

export const leaderboardQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});
export const leaderboardRowSchema = z.object({
  rank: z.number().int().positive(),
  alias: z.string(),
  full_track_pct: z.number(),
});
export const leaderboardResponseSchema = z.object({
  rows: z.array(leaderboardRowSchema),
});
export type LeaderboardResponse = z.infer<typeof leaderboardResponseSchema>;
