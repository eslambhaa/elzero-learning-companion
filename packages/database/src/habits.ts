import { sql } from 'drizzle-orm';
import {
  computeEta,
  habitsConfig,
  weeklyWindow,
  type Eta,
  type PlanCourse,
} from '@elzero/shared';
import type { Database, UserTransaction } from './index.js';
import { createProgressStore, type ProgressStructure } from './progress.js';
import { evaluateStageAccess } from './stage-access.js';
import { studyMinutes } from './study-sessions.js';

export type ReviewQueueEntry = {
  lessonKey: string;
  titleAr: string | null;
  titleEn: string | null;
  updatedAt: Date;
};
export type WeeklySummary = {
  completedItems: number;
  timerMinutes: number;
  evidence: { selfReport: number; githubUrl: number };
  from: Date;
  to: Date;
  lastActiveAt: Date | null;
};

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const weekMs = 7 * 86_400_000;

function checkUser(userId: unknown) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

async function asLearner(tx: UserTransaction, userId: string) {
  const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
  await tx.execute(sql`set local role authenticated`);
  await tx.execute(
    sql`select set_config('request.jwt.claims', ${claims}, true)`,
  );
}

// Lessons self-reported and assignments first submitted inside the bounds,
// read as the learner under RLS. Each assignment counts once, at its first
// submission.
async function completions(
  tx: UserTransaction,
  userId: string,
  fromMs: number,
  toMs: number,
) {
  const from = new Date(fromMs).toISOString();
  const to = new Date(toMs).toISOString();
  const [row] = await tx
    .select({
      lessons: sql<number>`(
        select count(*) from public.lesson_progress p
        where p.user_id = ${userId}
          and p.completed_at >= ${from}::timestamptz
          and p.completed_at < ${to}::timestamptz
      )`,
      assignments: sql<number>`(
        select count(*) from (
          select min(s.created_at) as first_at
          from public.assignment_submissions s
          where s.user_id = ${userId}
          group by s.content_item_id, s.content_version_id
        ) f
        where f.first_at >= ${from}::timestamptz
          and f.first_at < ${to}::timestamptz
      )`,
    })
    .from(sql`(select 1) as one`);
  return {
    lessons: Number(row?.lessons ?? 0),
    assignments: Number(row?.assignments ?? 0),
  };
}

// Read-only habit views. The server must supply the verified learner id;
// learner rows are read only as that learner, so RLS limits them to the
// caller. Nothing here writes.
export function createHabitsStore(
  db: Database,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  const store = {
    // Lessons flagged "review later", newest flag first. Lessons no longer in
    // the published version are left out, because there is nothing to open.
    async reviewQueue(userId: string): Promise<ReviewQueueEntry[]> {
      checkUser(userId);
      return db.transaction(async (tx) => {
        await asLearner(tx, userId);
        const flagged = await tx
          .select({
            lessonKey: sql<string>`lesson_key`,
            updatedAt: sql<string>`updated_at`,
          })
          .from(sql`public.lesson_notes`)
          .where(sql`user_id = ${userId} and review_later`)
          .orderBy(sql`updated_at desc, lesson_key`)
          .limit(habitsConfig.reviewQueueLimit);
        await tx.execute(sql`reset role`);
        const entries: ReviewQueueEntry[] = [];
        for (const { lessonKey, updatedAt } of flagged) {
          const [row] = await tx
            .select({
              result: sql<{
                lesson: { titleAr: string | null; titleEn: string | null };
              } | null>`result`,
            })
            .from(sql`lesson_read.get_lesson(${lessonKey}) as result`);
          const lesson = row?.result?.lesson;
          if (!lesson) continue;
          entries.push({
            lessonKey,
            titleAr: lesson.titleAr,
            titleEn: lesson.titleEn,
            updatedAt: new Date(updatedAt),
          });
        }
        return entries;
      });
    },
    // Completed items in each of the last pace-window weeks, oldest first.
    async completedPerWeek(userId: string): Promise<number[]> {
      checkUser(userId);
      const nowMs = now().getTime();
      return db.transaction(async (tx) => {
        await asLearner(tx, userId);
        const weeks: number[] = [];
        for (let back = habitsConfig.paceWindowWeeks; back > 0; back--) {
          const end = nowMs - (back - 1) * weekMs;
          const done = await completions(tx, userId, end - weekMs, end);
          weeks.push(done.lessons + done.assignments);
        }
        return weeks;
      });
    },
    // Remaining required items of the published version (each weighs 1)
    // over the recent weekly pace. No published version gives no estimate.
    async eta(userId: string): Promise<Eta> {
      const progress = await createProgressStore(db).get(userId);
      if (!progress.version) return { status: 'insufficient_data' };
      const { completed, required } = progress.completion.full;
      return computeEta({
        remainingRequired: required - completed,
        completedPerWeek: await store.completedPerWeek(userId),
      });
    },
    // The last 7 days in the learner's time zone. Timer minutes are an
    // estimate and are kept apart from completions.
    async weeklySummary(
      userId: string,
      { timeZone }: { timeZone: string },
    ): Promise<WeeklySummary> {
      checkUser(userId);
      const nowMs = now().getTime();
      const window = weeklyWindow({ nowMs, timeZone });
      return db.transaction(
        async (tx) => {
          await asLearner(tx, userId);
          const done = await completions(
            tx,
            userId,
            window.startMs,
            window.endMs,
          );
          const timerMinutes = await studyMinutes(tx, userId, window, nowMs);
          const [last] = await tx
            .select({
              at: sql<string | null>`greatest(
                (select max(completed_at) from public.lesson_progress
                  where user_id = ${userId}),
                (select max(created_at) from public.assignment_submissions
                  where user_id = ${userId}),
                (select max(coalesce(ended_at, started_at))
                  from public.study_sessions where user_id = ${userId}),
                (select max(updated_at) from public.lesson_notes
                  where user_id = ${userId})
              )`,
            })
            .from(sql`(select 1) as one`);
          return {
            completedItems: done.lessons + done.assignments,
            timerMinutes,
            evidence: {
              selfReport: done.lessons,
              githubUrl: done.assignments,
            },
            from: new Date(window.startMs),
            to: new Date(window.endMs),
            lastActiveAt: last?.at ? new Date(last.at) : null,
          };
        },
        { isolationLevel: 'repeatable read' },
      );
    },
    // Courses of the published version in Roadmap order with the learner's
    // remaining lessons and assignments. Locked courses are left out. The
    // content tables have no learner-readable item list, so the plan works
    // per course, not per item.
    async openCourses(userId: string): Promise<PlanCourse[]> {
      checkUser(userId);
      return db.transaction(
        async (tx) => {
          const [row] = await tx
            .select({ result: sql<ProgressStructure | null>`result` })
            .from(sql`progress_read.version_structure() as result`);
          const structure = row?.result;
          if (!structure) return [];
          await asLearner(tx, userId);
          const versionId = structure.versionId;
          const stages = await tx
            .select({
              key: sql<string>`stage_key`,
              titleAr: sql<string | null>`title_ar`,
              titleEn: sql<string | null>`title_en`,
            })
            .from(sql`public.stage_versions`)
            .where(sql`content_version_id = ${versionId}::uuid`)
            .orderBy(sql`position`);
          // Both lists come from one snapshot in position order.
          if (stages.length !== structure.stages.length)
            throw new Error('Course structure changed.');
          const done = new Map<string, number>();
          const records = await tx
            .select({
              stageId: sql<string>`stage_version_id`,
              items: sql<number>`count(distinct content_item_id)`,
            })
            .from(
              sql`(select stage_version_id, content_item_id from public.lesson_progress
                where user_id = ${userId} and content_version_id = ${versionId}::uuid
                union all
                select stage_version_id, content_item_id from public.assignment_submissions
                where user_id = ${userId} and content_version_id = ${versionId}::uuid) d`,
            )
            .groupBy(sql`stage_version_id`);
          for (const { stageId, items } of records)
            done.set(stageId, Number(items));
          const courses: PlanCourse[] = [];
          for (const [index, stage] of structure.stages.entries()) {
            const course = stages[index];
            if (!course) continue;
            const remaining =
              stage.lessons +
              stage.assignments -
              (done.get(stage.stageId) ?? 0);
            if (remaining <= 0) continue;
            const access = await evaluateStageAccess(
              tx,
              userId,
              versionId,
              stage.stageId,
            );
            if (access === 'locked') continue;
            courses.push({ ...course, remaining });
          }
          return courses;
        },
        { isolationLevel: 'repeatable read' },
      );
    },
  };
  return store;
}
export type HabitsStore = ReturnType<typeof createHabitsStore>;
