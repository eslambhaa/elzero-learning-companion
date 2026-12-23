// Per-process, per-learner fixed-window limit for write routes. It runs before
// any store call. An expired entry is removed before admitting a new identity,
// and a full table rejects new learners without touching live entries.
export const PROGRESS_WRITES_PER_WINDOW = 30;
export const SUBMISSIONS_PER_WINDOW = 10;
export const PLACEMENT_WRITES_PER_WINDOW = 10;
export const STUDY_SESSION_WRITES_PER_WINDOW = 30;
export const MANUAL_REVIEW_WRITES_PER_WINDOW = 30;
// Friends, blocks and reports (#34): every community write, and exact alias
// searches (a guard against alias enumeration).
export const COMMUNITY_WRITES_PER_WINDOW = 30;
export const COMMUNITY_SEARCHES_PER_WINDOW = 20;
// Moderation actions by one moderator (#124); queue and hold reads are not
// limited. Showcase writes use a separate COMMUNITY_WRITES_PER_WINDOW bucket.
export const MODERATION_WRITES_PER_WINDOW = 30;
// Role changes by one admin (#37, 37a); reads are not limited.
export const ADMIN_ROLE_WRITES_PER_WINDOW = 30;
// XP reversals and certificate revocations by one admin, one shared limit
// apart from role changes (#37, 37c); reads are not limited.
export const ADMIN_ACTION_WRITES_PER_WINDOW = 30;
// Notification switch changes and read-state changes (#38, 38a), each.
export const NOTIFICATION_WRITES_PER_WINDOW = 30;
// Analytics reads by one admin (#39, 39a): each read scans every learner's
// records, so reads are limited too.
export const ANALYTICS_READS_PER_WINDOW = 10;
// Code editor draft saves (#126); draft reads are not limited.
export const DRAFT_WRITES_PER_WINDOW = 30;
// Planner week-plan saves and review-schedule moves (#84c), one shared limit;
// reads are not limited.
export const PLANNER_WRITES_PER_WINDOW = 30;
// Data exports by one learner (#40 40f): each reads every own table.
export const EXPORTS_PER_WINDOW = 5;
export const WRITE_WINDOW_MS = 60_000;
export const WRITE_MAX_IDENTITIES = 10_000;

export type WriteLimitResult = { ok: true } | { retryAfterSeconds: number };

export function createWriteLimit({
  windowMs = WRITE_WINDOW_MS,
  maxPerWindow,
  maxIdentities = WRITE_MAX_IDENTITIES,
}: {
  windowMs?: number;
  maxPerWindow: number;
  maxIdentities?: number;
}) {
  const users = new Map<string, { since: number; count: number }>();
  return {
    check(user: string, now = Date.now()): WriteLimitResult {
      const entry = users.get(user);
      if (entry && now - entry.since < windowMs) {
        if (entry.count >= maxPerWindow)
          return {
            retryAfterSeconds: Math.max(
              1,
              Math.ceil((entry.since + windowMs - now) / 1000),
            ),
          };
        entry.count++;
        return { ok: true };
      }
      for (const [key, value] of users) {
        if (now - value.since >= windowMs) users.delete(key);
      }
      if (users.size >= maxIdentities)
        return { retryAfterSeconds: Math.ceil(windowMs / 1000) };
      users.set(user, { since: now, count: 1 });
      return { ok: true };
    },
  };
}
