import { sql } from 'drizzle-orm';
import type { Database, UserTransaction } from './index.js';
import { evaluateStageAccess } from './stage-access.js';

export type LessonNote = {
  text: string;
  version: number;
  reviewLater: boolean;
  updatedAt: Date | null;
};
export type LessonNoteSave = {
  text: string;
  reviewLater: boolean;
  baseVersion: number;
};
export type LessonNoteReadResult =
  { outcome: 'ok'; note: LessonNote } | { outcome: 'not_found' | 'locked' };
export type LessonNoteSaveResult =
  | { outcome: 'ok' | 'conflict'; note: LessonNote }
  | { outcome: 'not_found' | 'locked' };

type StoredNote = {
  text: string;
  version: number;
  reviewLater: boolean;
  updatedAt: string | null;
};
type Saved =
  { outcome: 'not_found' } | { outcome: 'ok' | 'conflict'; note: StoredNote };

// Same format as contentKeySchema in @elzero/shared.
const itemKeyFormat = /^[a-z0-9]+([._-][a-z0-9]+)*$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const maxText = 20000;
const empty: LessonNote = {
  text: '',
  version: 0,
  reviewLater: false,
  updatedAt: null,
};

const toNote = (note: StoredNote): LessonNote => ({
  text: note.text,
  version: note.version,
  reviewLater: note.reviewLater,
  updatedAt: note.updatedAt === null ? null : new Date(note.updatedAt),
});

// Resolves the lesson as the API role, then checks the stage as the learner.
// The transaction is left in the learner's role.
async function lessonAccess(
  tx: UserTransaction,
  userId: string,
  lessonKey: string,
): Promise<'ok' | 'not_found' | 'locked'> {
  const [row] = await tx
    .select({
      result: sql<{ versionId: string; stageId: string } | null>`result`,
    })
    .from(sql`lesson_read.get_lesson(${lessonKey}) as result`);
  const found = row?.result;
  if (!found) return 'not_found';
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
  return access === 'locked' ? 'locked' : 'ok';
}

const validKey = (lessonKey: unknown): lessonKey is string =>
  typeof lessonKey === 'string' &&
  lessonKey.length <= 100 &&
  itemKeyFormat.test(lessonKey);

function checkUser(userId: unknown) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

export function createLessonNoteStore(db: Database) {
  return {
    // The server must supply the verified learner identity. Like lesson reads,
    // only a locked stage is refused. The note is read as the learner, so RLS
    // limits it to their own row.
    async get(
      userId: string,
      lessonKey: string,
    ): Promise<LessonNoteReadResult> {
      checkUser(userId);
      if (!validKey(lessonKey)) return { outcome: 'not_found' };
      return db.transaction(async (tx) => {
        const access = await lessonAccess(tx, userId, lessonKey);
        if (access !== 'ok') return { outcome: access };
        const [row] = await tx
          .select({
            text: sql<string>`body`,
            version: sql<number>`version`,
            reviewLater: sql<boolean>`review_later`,
            updatedAt: sql<string>`updated_at`,
          })
          .from(sql`public.lesson_notes`)
          .where(sql`user_id = ${userId} and lesson_key = ${lessonKey}`);
        if (!row) return { outcome: 'ok', note: empty };
        return {
          outcome: 'ok',
          note: {
            text: row.text,
            version: Number(row.version),
            reviewLater: row.reviewLater,
            updatedAt: new Date(row.updatedAt),
          },
        };
      });
    },
    // Saves only when baseVersion matches the stored version; otherwise the
    // result is a conflict carrying the stored note, and nothing is written.
    async save(
      userId: string,
      lessonKey: string,
      { text, reviewLater, baseVersion }: LessonNoteSave,
    ): Promise<LessonNoteSaveResult> {
      checkUser(userId);
      if (
        typeof text !== 'string' ||
        text.length > maxText ||
        text.includes('\u0000') ||
        typeof reviewLater !== 'boolean' ||
        !Number.isInteger(baseVersion) ||
        baseVersion < 0
      )
        throw new Error('Invalid note.');
      if (!validKey(lessonKey)) return { outcome: 'not_found' };
      return db.transaction(async (tx) => {
        const access = await lessonAccess(tx, userId, lessonKey);
        if (access !== 'ok') return { outcome: access };
        await tx.execute(sql`reset role`);
        const [row] = await tx
          .select({ result: sql<Saved>`result` })
          .from(
            sql`lesson_notes_private.save_note(${userId}::uuid, ${lessonKey}, ${text}, ${reviewLater}::boolean, ${baseVersion}::integer) as result`,
          );
        const saved = row?.result;
        if (!saved) throw new Error('Lesson note was not saved.');
        if (saved.outcome === 'not_found') return { outcome: 'not_found' };
        return { outcome: saved.outcome, note: toNote(saved.note) };
      });
    },
  };
}
export type LessonNoteStore = ReturnType<typeof createLessonNoteStore>;
