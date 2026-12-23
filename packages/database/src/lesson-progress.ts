import { sql } from 'drizzle-orm';
import type { Database } from './index.js';
import { lessonInstance, lessonInstancePattern } from './lesson-instance.js';
import { evaluateStageAccess } from './stage-access.js';

export type LessonCompletion = {
  lessonKey: string;
  evidenceSource: 'self_report';
  verificationStatus: 'unverified';
  completedAt: Date;
};
export type LessonProgressResult =
  | {
      outcome: 'ok';
      record: LessonCompletion;
      stageAccess: 'available' | 'unknown';
    }
  | { outcome: 'not_found' | 'locked' | 'key_conflict' | 'lesson_changed' };

type Recorded =
  | { outcome: 'not_found' | 'key_conflict' }
  | {
      outcome: 'ok';
      evidenceSource: string;
      verificationStatus: string;
      completedAt: string;
    };

type Lesson = { id: string; versionId: string; stageId: string };

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const key = /^[A-Za-z0-9_-]{8,128}$/;
// Same format as contentKeySchema in @elzero/shared.
const itemKeyFormat = /^[a-z0-9]+([._-][a-z0-9]+)*$/;

export function createLessonProgressStore(db: Database) {
  return {
    // The server must supply the verified learner identity. The lesson is
    // resolved by its key as the API role; the stage gate runs as that
    // learner; only the recorder runs as the API role. Only a locked stage is
    // refused: a stage with no reviewed rule (unknown) is recorded, as the
    // lesson read, notes and code drafts allow it. The item id stays here.
    // `instance`, when given, is the one the lesson read handed out: if the
    // key now names another published item, nothing is written and the
    // caller is told the lesson changed (#187 item 3). A locked stage is
    // refused first, so a locked lesson never answers lesson_changed.
    async complete(
      userId: string,
      lessonKey: string,
      idempotencyKey: string,
      instance?: string,
    ): Promise<LessonProgressResult> {
      if (typeof userId !== 'string' || !uuid.test(userId))
        throw new Error('Invalid learner id.');
      if (typeof idempotencyKey !== 'string' || !key.test(idempotencyKey))
        throw new Error('Invalid idempotency key.');
      if (
        instance !== undefined &&
        (typeof instance !== 'string' || !lessonInstancePattern.test(instance))
      )
        throw new Error('Invalid lesson instance.');
      if (
        typeof lessonKey !== 'string' ||
        lessonKey.length > 100 ||
        !itemKeyFormat.test(lessonKey)
      )
        return { outcome: 'not_found' };
      return db.transaction(async (tx) => {
        const [resolved] = await tx
          .select({ result: sql<Lesson | null>`result` })
          .from(
            sql`(select jsonb_build_object('id', g.r -> 'lesson' ->> 'id',
              'versionId', g.r ->> 'versionId', 'stageId', g.r ->> 'stageId') result
              from (select lesson_read.get_lesson(${lessonKey}) r) g
              where g.r is not null) found`,
          );
        const lesson = resolved?.result;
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
        if (access === 'locked') return { outcome: 'locked' };
        await tx.execute(sql`reset role`);
        // After the stage check, so a locked lesson answers 403 whatever
        // instance is sent; still before any write or stored key.
        if (instance !== undefined && instance !== lessonInstance(lesson.id))
          return { outcome: 'lesson_changed' };

        const [row] = await tx
          .select({ result: sql<Recorded>`result` })
          .from(
            sql`lesson_progress_private.record_completion(${userId}::uuid, ${lesson.id}::uuid, ${idempotencyKey}) as result`,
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
          stageAccess: access,
          record: {
            lessonKey,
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
