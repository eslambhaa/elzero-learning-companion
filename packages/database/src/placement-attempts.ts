import { sql } from 'drizzle-orm';
import type { Database } from './index.js';

// Pins and the theory component only. Practical grading and any pass/fail
// decision are not part of this store.
export type PlacementAttempt = {
  id: string;
  stageKey: string;
  assessmentRevision: number;
  configVersion: number;
  theoryScore: number | null;
  startedAt: Date;
  submittedAt: Date | null;
};
export type PlacementQuestion = { questionKey: string; prompt: string };
export type PlacementAnswer = { questionKey: string; answer: string };

export type PlacementStartResult =
  { outcome: 'ok'; attempt: PlacementAttempt } | { outcome: 'not_found' };
export type PlacementQuestionsResult =
  { outcome: 'ok'; questions: PlacementQuestion[] } | { outcome: 'not_found' };
export type PlacementSubmitResult =
  | { outcome: 'ok'; attempt: PlacementAttempt }
  | { outcome: 'not_found' | 'already_submitted' | 'invalid_answers' };
export type PlacementAttemptResult =
  { outcome: 'ok'; attempt: PlacementAttempt } | { outcome: 'not_found' };

type StoredAttempt = Omit<
  PlacementAttempt,
  'theoryScore' | 'startedAt' | 'submittedAt'
> & {
  theoryScore: number | string | null;
  startedAt: string;
  submittedAt: string | null;
};

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
// Same format as contentKeySchema in @elzero/shared.
const stageKeyFormat = /^[a-z0-9]+([._-][a-z0-9]+)*$/;

function checkUser(userId: string) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

const isId = (value: unknown): value is string =>
  typeof value === 'string' && uuid.test(value);

function attempt(stored: StoredAttempt): PlacementAttempt {
  return {
    id: stored.id,
    stageKey: stored.stageKey,
    assessmentRevision: stored.assessmentRevision,
    configVersion: stored.configVersion,
    theoryScore:
      stored.theoryScore === null ? null : Number(stored.theoryScore),
    startedAt: new Date(stored.startedAt),
    submittedAt:
      stored.submittedAt === null ? null : new Date(stored.submittedAt),
  };
}

export function createPlacementAttemptStore(db: Database) {
  // Runs one placement function as the API role and returns its JSON result.
  const call = async <T>(query: ReturnType<typeof sql>) => {
    const [row] = await db
      .select({ result: sql<T | null>`result` })
      .from(sql`${query} as result`);
    return row?.result ?? null;
  };
  return {
    // The server must supply the verified learner identity.
    async start(
      userId: string,
      stageKey: string,
    ): Promise<PlacementStartResult> {
      checkUser(userId);
      if (
        typeof stageKey !== 'string' ||
        stageKey.length > 100 ||
        !stageKeyFormat.test(stageKey)
      )
        return { outcome: 'not_found' };
      const result = await call<
        { outcome: 'not_found' } | { outcome: 'ok'; attempt: StoredAttempt }
      >(
        sql`placement_attempts_private.start_attempt(${userId}::uuid, ${stageKey})`,
      );
      if (!result) throw new Error('Placement attempt was not started.');
      if (result.outcome !== 'ok') return { outcome: 'not_found' };
      return { outcome: 'ok', attempt: attempt(result.attempt) };
    },
    async questions(
      userId: string,
      attemptId: string,
    ): Promise<PlacementQuestionsResult> {
      checkUser(userId);
      if (!isId(attemptId)) return { outcome: 'not_found' };
      const result = await call<{ questions: PlacementQuestion[] }>(
        sql`placement_attempts_private.get_questions(${userId}::uuid, ${attemptId}::uuid)`,
      );
      if (!result) return { outcome: 'not_found' };
      return {
        outcome: 'ok',
        questions: result.questions.map(({ questionKey, prompt }) => ({
          questionKey,
          prompt,
        })),
      };
    },
    async submit(
      userId: string,
      attemptId: string,
      answers: PlacementAnswer[],
    ): Promise<PlacementSubmitResult> {
      checkUser(userId);
      if (!isId(attemptId)) return { outcome: 'not_found' };
      const payload = JSON.stringify(
        answers.map(({ questionKey, answer }) => ({ questionKey, answer })),
      );
      const result = await call<
        | { outcome: 'not_found' | 'already_submitted' | 'invalid_answers' }
        | { outcome: 'ok'; attempt: StoredAttempt }
      >(
        sql`placement_attempts_private.submit_attempt(${userId}::uuid, ${attemptId}::uuid, ${payload}::jsonb)`,
      );
      if (!result) throw new Error('Placement attempt was not submitted.');
      if (result.outcome !== 'ok') return { outcome: result.outcome };
      return { outcome: 'ok', attempt: attempt(result.attempt) };
    },
    async get(
      userId: string,
      attemptId: string,
    ): Promise<PlacementAttemptResult> {
      checkUser(userId);
      if (!isId(attemptId)) return { outcome: 'not_found' };
      const result = await call<StoredAttempt>(
        sql`placement_attempts_private.get_attempt(${userId}::uuid, ${attemptId}::uuid)`,
      );
      if (!result) return { outcome: 'not_found' };
      return { outcome: 'ok', attempt: attempt(result) };
    },
  };
}
export type PlacementAttemptStore = ReturnType<
  typeof createPlacementAttemptStore
>;
