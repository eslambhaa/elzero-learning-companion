import { sql } from 'drizzle-orm';
import type { Database } from './index.js';
import { withUserContext } from './index.js';

export type MilestoneRecord = { threshold: number; recordedAt: Date };

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function checkUser(userId: unknown) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

// Full Track milestone badges (#84c). The API records each threshold the
// learner's server-side percentage reached, once, through
// planner_private.record_milestones; a recorded badge is never taken away.
export function createMilestoneStore(db: Database) {
  return {
    async record(userId: string, thresholds: number[], versionLabel: string) {
      checkUser(userId);
      if (thresholds.length === 0) return;
      const value = `{${thresholds.map((t) => String(Math.trunc(t))).join(',')}}`;
      await db.execute(
        sql`select planner_private.record_milestones(${userId}::uuid, ${value}::integer[], ${versionLabel}::text)`,
      );
    },
    // The learner's recorded milestones, read as the learner under RLS.
    list(userId: string): Promise<MilestoneRecord[]> {
      checkUser(userId);
      return withUserContext(db, userId, async (tx) => {
        const rows = await tx
          .select({
            threshold: sql<number>`threshold`,
            recordedAt: sql<string>`recorded_at`,
          })
          .from(sql`public.learner_milestones`)
          .where(sql`user_id = ${userId}`)
          .orderBy(sql`threshold`);
        return rows.map((row) => ({
          threshold: Number(row.threshold),
          recordedAt: new Date(row.recordedAt),
        }));
      });
    },
  };
}
export type MilestoneStore = ReturnType<typeof createMilestoneStore>;
