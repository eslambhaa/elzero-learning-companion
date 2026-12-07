import { sql } from 'drizzle-orm';
import {
  localDateTime,
  resolveTimeZone,
  streakConfig,
  type StreakResponse,
} from '@elzero/shared';
import type { Database } from './index.js';

export type StreakRecordResult =
  'attributed' | 'grace' | 'duplicate' | 'ignored';
export type StreakStore = {
  // Server-verified events only; the caller supplies the learner identity.
  recordActivity(input: {
    userId: string;
    kind: string;
    ref: string;
    occurredAt: Date;
    timeZone: string | null | undefined;
  }): Promise<StreakRecordResult>;
  streakFor(
    userId: string,
    timeZone: string | null | undefined,
    now: Date,
  ): Promise<StreakResponse>;
};

const eligible: readonly string[] = streakConfig.eligibleKinds;

// Attribution and totals happen in streak_private (migration 0020), which only
// the API role may execute.
export function createStreakStore(
  db: Database,
  config: { ruleVersion: number; graceHours: number } = streakConfig,
): StreakStore {
  return {
    async recordActivity({ userId, kind, ref, occurredAt, timeZone }) {
      if (!eligible.includes(kind)) return 'ignored';
      const [row] = await db
        .select({ result: sql<StreakRecordResult>`result` })
        .from(
          sql`streak_private.record_activity(${userId}::uuid, ${kind}, ${ref}, ${occurredAt.toISOString()}::timestamptz, ${resolveTimeZone(timeZone)}, ${config.ruleVersion}::integer, ${config.graceHours}::integer) as result`,
        );
      if (!row) throw new Error('Streak activity was not recorded.');
      return row.result;
    },
    async streakFor(userId, timeZone, now) {
      const today = localDateTime(now, resolveTimeZone(timeZone)).date;
      const [row] = await db
        .select({
          current: sql<number>`"current"`,
          longest: sql<number>`longest`,
          lastDate: sql<string | null>`to_char(last_date, 'YYYY-MM-DD')`,
        })
        .from(sql`streak_private.summary(${userId}::uuid, ${today}::date)`);
      if (!row) throw new Error('Streak summary is unavailable.');
      return {
        current: row.current,
        longest: row.longest,
        lastAttributedDate: row.lastDate,
        ruleVersion: config.ruleVersion,
      };
    },
  };
}
