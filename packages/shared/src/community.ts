import { z } from 'zod';
import { challengeSeeds } from './challenges.js';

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
  // Present only while a moderator has paused the learner's access (#124).
  suspended: z.literal(true).optional(),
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

// Friends, blocks and reports (#34, 34a). Only aliases, percents, timestamps
// and friend-request ids cross the API; never a user id.
export const communityTargetSchema = z.object({ alias: aliasSchema });

export const reportReasons = [
  'harassment',
  'spam',
  'inappropriate',
  'impersonation',
  'other',
] as const;
export type ReportReason = (typeof reportReasons)[number];

// Trimmed, 1-500 characters. Control characters other than a newline (C0
// and C1) and format characters (bidi controls, zero-width and other
// invisible characters) are refused, so the moderator reads the text as it
// was written. A carriage return is folded into the newline first.
export const reportDetailsSchema = z
  .string()
  .max(2000)
  .transform((value) => value.replace(/\r\n?/g, '\n').trim())
  .pipe(
    z
      .string()
      .min(1)
      .max(500)
      .regex(/^(?:\n|[^\p{Cc}\p{Cf}])*$/u),
  );
export const communityReportSchema = z.object({
  alias: aliasSchema,
  reason: z.enum(reportReasons),
  details: reportDetailsSchema.optional(),
});

export const friendRelationSchema = z.enum([
  'none',
  'friend',
  'outgoing',
  'incoming',
]);
export const memberSearchQuerySchema = z.object({ alias: aliasSchema });
export const memberSearchResponseSchema = z
  .object({
    alias: z.string(),
    full_track_pct: z.number(),
    relation: friendRelationSchema,
    request_id: z.string().uuid().optional(),
  })
  .strict();
export type MemberSearchResponse = z.infer<typeof memberSearchResponseSchema>;

export const friendRequestCreatedSchema = z
  .object({ request_id: z.string().uuid() })
  .strict();

const pendingRequestSchema = z
  .object({
    request_id: z.string().uuid(),
    alias: z.string(),
    full_track_pct: z.number(),
    sent_at: z.string().datetime(),
  })
  .strict();
export const friendsResponseSchema = z
  .object({
    friends: z.array(
      z
        .object({
          alias: z.string(),
          full_track_pct: z.number(),
          since: z.string().datetime(),
        })
        .strict(),
    ),
    incoming: z.array(pendingRequestSchema),
    outgoing: z.array(pendingRequestSchema),
    blocked: z.array(
      z
        .object({ alias: z.string(), blocked_at: z.string().datetime() })
        .strict(),
    ),
  })
  .strict();
export type FriendsResponse = z.infer<typeof friendsResponseSchema>;

// Friend challenges (#123, 34b): a friend invited to one of the #28
// challenges, both counted over the inviter's period, verified passes only.
// Rows carry aliases, the challenge and capped progress; never a user id.
export const friendChallengeKeys = [
  ...new Set(challengeSeeds.map((seed) => seed.key)),
] as [string, ...string[]];
export const friendChallengeCreateSchema = z.object({
  alias: aliasSchema,
  key: z.enum(friendChallengeKeys),
});
export const friendChallengeCreatedSchema = z
  .object({ challenge_id: z.string().uuid() })
  .strict();
export const friendChallengeSchema = z
  .object({
    challenge_id: z.string().uuid(),
    role: z.enum(['sent', 'received']),
    alias: z.string(),
    key: z.enum(friendChallengeKeys),
    kind: z.enum(['weekly', 'monthly']),
    version: z.number().int().positive(),
    target: z.number().int().positive(),
    // Exclusive.
    period_end: z.string().date(),
    ends_at: z.string().datetime(),
    state: z.enum(['pending', 'active', 'finished']),
    my_progress: z.number().int().nonnegative(),
    // The friend's progress is shared only once the invite is accepted.
    friend_progress: z.number().int().nonnegative().nullable(),
  })
  .strict()
  .refine(
    (row) => (row.friend_progress === null) === (row.state === 'pending'),
    {
      message: 'friend_progress is null exactly while pending',
      path: ['friend_progress'],
    },
  );
export const friendChallengesResponseSchema = z
  .object({ challenges: z.array(friendChallengeSchema) })
  .strict();
export type FriendChallengesResponse = z.infer<
  typeof friendChallengesResponseSchema
>;
