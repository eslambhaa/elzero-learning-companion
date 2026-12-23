import { sql } from 'drizzle-orm';
import type { Database } from './index.js';
import { lessonInstance } from './lesson-instance.js';
import { evaluateStageAccess } from './stage-access.js';

type Titles = { titleAr: string | null; titleEn: string | null };
export type LessonReadCompletion = { completedAt: Date };
export type LessonRead = {
  lesson: Titles & {
    key: string;
    sourceUrl: string | null;
    completion: LessonReadCompletion | null;
  };
  course: Titles & { key: string };
  outline: (Titles & { key: string; completed: boolean })[];
  /** The opaque mark of the published item (#187 item 3); never an id. */
  instance: string;
};
export type LessonReadResult =
  { outcome: 'ok'; lesson: LessonRead } | { outcome: 'not_found' | 'locked' };

type ResolvedTitles = Titles & { id: string; key: string };
type Resolved = {
  versionId: string;
  stageId: string;
  lesson: ResolvedTitles & { sourceUrl: string | null };
  course: Titles & { key: string };
  outline: ResolvedTitles[];
};

// Same format as contentKeySchema in @elzero/shared.
const itemKeyFormat = /^[a-z0-9]+([._-][a-z0-9]+)*$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function createLessonStore(db: Database) {
  return {
    // The server must supply the verified learner identity. The lesson is
    // read as the API role; the stage gate and the learner's own completions
    // are read as that learner. Only a locked stage is refused, because most
    // stages have no reviewed rule yet. Item, stage and version ids stay here.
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

        // The learner's own rows only (RLS), in the published version.
        const ids = [
          ...new Set([found.lesson.id, ...found.outline.map((o) => o.id)]),
        ].filter((id) => uuid.test(id));
        const done = await tx
          .select({
            itemId: sql<string>`content_item_id`,
            completedAt: sql<string | Date>`completed_at`,
          })
          .from(sql`public.lesson_progress`)
          .where(
            sql`user_id = ${userId}::uuid
              and content_version_id = ${found.versionId}::uuid
              and content_item_id = any(string_to_array(${ids.join(',')}, ',')::uuid[])`,
          );
        const completedAt = new Map(
          done.map((d) => [d.itemId, new Date(d.completedAt)]),
        );
        const own = completedAt.get(found.lesson.id);
        return {
          outcome: 'ok',
          lesson: {
            lesson: {
              key: found.lesson.key,
              titleAr: found.lesson.titleAr,
              titleEn: found.lesson.titleEn,
              sourceUrl: found.lesson.sourceUrl,
              completion: own ? { completedAt: own } : null,
            },
            course: {
              key: found.course.key,
              titleAr: found.course.titleAr,
              titleEn: found.course.titleEn,
            },
            outline: found.outline.map((item) => ({
              key: item.key,
              titleAr: item.titleAr,
              titleEn: item.titleEn,
              completed: completedAt.has(item.id),
            })),
            instance: lessonInstance(found.lesson.id),
          },
        };
      });
    },
  };
}
export type LessonStore = ReturnType<typeof createLessonStore>;
