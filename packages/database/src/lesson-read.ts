import { sql } from 'drizzle-orm';
import type { Database } from './index.js';
import { evaluateStageAccess } from './stage-access.js';

type Titles = { titleAr: string | null; titleEn: string | null };
export type LessonRead = {
  lesson: Titles & { key: string; sourceUrl: string | null };
  course: Titles & { key: string };
  outline: (Titles & { key: string })[];
};
export type LessonReadResult =
  { outcome: 'ok'; lesson: LessonRead } | { outcome: 'not_found' | 'locked' };

type Resolved = LessonRead & { versionId: string; stageId: string };

// Same format as contentKeySchema in @elzero/shared.
const itemKeyFormat = /^[a-z0-9]+([._-][a-z0-9]+)*$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function createLessonStore(db: Database) {
  return {
    // The server must supply the verified learner identity. The lesson is
    // read as the API role; the stage gate runs as that learner. Only a
    // locked stage is refused, because most stages have no reviewed rule yet.
    async get(userId: string, itemKey: string): Promise<LessonReadResult> {
      if (typeof userId !== 'string' || !uuid.test(userId))
        throw new Error('Invalid learner id.');
      if (
        typeof itemKey !== 'string' ||
        itemKey.length > 100 ||
        !itemKeyFormat.test(itemKey)
      )
        return { outcome: 'not_found' };
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select({ result: sql<Resolved | null>`result` })
          .from(sql`lesson_read.get_lesson(${itemKey}) as result`);
        const found = row?.result;
        if (!found) return { outcome: 'not_found' };

        const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
        await tx.execute(sql`set local role authenticated`);
        await tx.execute(
          sql`select set_config('request.jwt.claims', ${claims}, true)`,
        );
        const access = await evaluateStageAccess(
          tx,
          userId,
          found.versionId,
          found.stageId,
        );
        if (access === 'locked') return { outcome: 'locked' };
        return {
          outcome: 'ok',
          lesson: {
            lesson: found.lesson,
            course: found.course,
            outline: found.outline,
          },
        };
      });
    },
  };
}
export type LessonStore = ReturnType<typeof createLessonStore>;
