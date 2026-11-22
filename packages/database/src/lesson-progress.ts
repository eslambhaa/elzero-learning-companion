import { sql } from 'drizzle-orm';
import type { Database } from './index.js';
import { evaluateStageAccess } from './stage-access.js';

export type LessonCompletion = {
  lessonId: string;
  evidenceSource: 'self_report';
  verificationStatus: 'unverified';
  completedAt: Date;
};
export type LessonProgressResult =
  | { outcome: 'ok'; record: LessonCompletion; stageAccess: 'available' }
  | { outcome: 'not_found' | 'locked' | 'unknown' | 'key_conflict' };

type Recorded =
  | { outcome: 'not_found' | 'key_conflict' }
  | {
      outcome: 'ok';
      lessonId: string;
      evidenceSource: string;
      verificationStatus: string;
      completedAt: string;
    };

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const key = /^[A-Za-z0-9_-]{8,128}$/;

export function createLessonProgressStore(db: Database) {
  return {
    // The server must supply the verified learner identity. The stage gate
    // runs as that learner; only the recorder runs as the API role.
    async complete(
      userId: string,
      lessonId: string,
      idempotencyKey: string,
    ): Promise<LessonProgressResult> {
      if (typeof userId !== 'string' || !uuid.test(userId))
        throw new Error('Invalid learner id.');
      if (typeof idempotencyKey !== 'string' || !key.test(idempotencyKey))
        throw new Error('Invalid idempotency key.');
      if (typeof lessonId !== 'string' || !uuid.test(lessonId))
        return { outcome: 'not_found' };
      return db.transaction(async (tx) => {
        const [lesson] = await tx
          .select({
            versionId: sql<string>`version_id`,
            stageId: sql<string>`stage_id`,
          })
          .from(sql`lesson_progress_private.resolve_lesson(${lessonId}::uuid)`);
        if (!lesson) return { outcome: 'not_found' };

        const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
        await tx.execute(sql`set local role authenticated`);
        await tx.execute(
          sql`select set_config('request.jwt.claims', ${claims}, true)`,
        );
        const access = await evaluateStageAccess(
          tx,
          userId,
          lesson.versionId,
          lesson.stageId,
        );
        if (access !== 'available') return { outcome: access };
        await tx.execute(sql`reset role`);

        const [row] = await tx
          .select({ result: sql<Recorded>`result` })
          .from(
            sql`lesson_progress_private.record_completion(${userId}::uuid, ${lessonId}::uuid, ${idempotencyKey}) as result`,
          );
        const recorded = row?.result;
        if (!recorded) throw new Error('Lesson progress was not recorded.');
        if (recorded.outcome !== 'ok') return { outcome: recorded.outcome };
        if (
          recorded.evidenceSource !== 'self_report' ||
          recorded.verificationStatus !== 'unverified'
        )
          throw new Error('Unexpected lesson progress record.');
        return {
          outcome: 'ok',
          stageAccess: 'available',
          record: {
            lessonId: recorded.lessonId,
            evidenceSource: 'self_report',
            verificationStatus: 'unverified',
            completedAt: new Date(recorded.completedAt),
          },
        };
      });
    },
  };
}
export type LessonProgressStore = ReturnType<typeof createLessonProgressStore>;
