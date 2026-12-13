import { and, eq, inArray, sql } from 'drizzle-orm';
import { type Database } from './index.js';
import { evaluateStageAccess } from './stage-access.js';
import { assignmentSubmissions, stageProgress } from './schema.js';

export type ProgressStructure = {
  versionId: string;
  label: string;
  stages: {
    stageId: string;
    classification: 'main' | 'extra' | null;
    lessons: number;
    assignments: number;
    quiz: 'available' | 'absent' | null;
  }[];
};

export type ProgressRecord = {
  stageId: string;
  itemId: string;
  verificationStatus: string;
};

export type ProgressInput = {
  structure: ProgressStructure | null;
  lessonRecords: ProgressRecord[];
  submissionRecords: ProgressRecord[];
  // 'completed' comes from server stage progress; the rest from stage access.
  stageStates: Map<string, 'completed' | 'available' | 'locked' | 'unknown'>;
};

type Count = { completed: number; required: number };
type Breakdown = Count & {
  percent: number | null;
  lessons: Count;
  assignments: Count;
  quizzes: Count;
};
type Ratio = {
  completedWeight: number;
  requiredWeight: number;
  percent: number | null;
};

export type Progress = {
  version: { label: string } | null;
  completion: { core: Breakdown | null; full: Breakdown };
  weighted: { weightSource: 'default'; core: Ratio | null; full: Ratio };
  stageUnlock: {
    total: number;
    unlocked: number;
    percent: number | null;
    states: {
      completed: number;
      available: number;
      locked: number;
      unknown: number;
    };
  };
  evidence: {
    bySource: { selfReport: number; githubUrl: number };
    byVerification: { unverified: number; verified: number };
  };
  unclassifiedStageCount: number;
};

// Every item weighs 1 today. Published weights are a later decision.
const weights = { lesson: 1, assignment: 1, quiz: 1 };
const itemWeight = (kind: keyof typeof weights) => weights[kind];

const percentOf = (completed: number, required: number) =>
  required === 0 ? null : (completed * 100) / required;

const distinctByStage = (records: ProgressRecord[]) => {
  const byStage = new Map<string, Set<string>>();
  for (const { stageId, itemId } of records) {
    const items = byStage.get(stageId) ?? new Set<string>();
    items.add(itemId);
    byStage.set(stageId, items);
  }
  return byStage;
};

// Pure: no database access, so the rules can be tested directly.
export function calculateProgress(input: ProgressInput): Progress {
  const { structure, lessonRecords, submissionRecords, stageStates } = input;
  const stages = structure?.stages ?? [];
  const lessonsDone = distinctByStage(lessonRecords);
  const assignmentsDone = distinctByStage(submissionRecords);

  const sum = (included: typeof stages) => {
    const lessons = { completed: 0, required: 0 };
    const assignments = { completed: 0, required: 0 };
    const quizzes = { completed: 0, required: 0 };
    for (const stage of included) {
      lessons.required += stage.lessons;
      lessons.completed += lessonsDone.get(stage.stageId)?.size ?? 0;
      assignments.required += stage.assignments;
      assignments.completed += assignmentsDone.get(stage.stageId)?.size ?? 0;
      // Quiz results are not recorded yet, so a quiz is never completed.
      quizzes.required += stage.quiz === 'available' ? 1 : 0;
    }
    const completed =
      lessons.completed + assignments.completed + quizzes.completed;
    const required = lessons.required + assignments.required + quizzes.required;
    const breakdown: Breakdown = {
      completed,
      required,
      percent: percentOf(completed, required),
      lessons,
      assignments,
      quizzes,
    };
    const completedWeight =
      lessons.completed * itemWeight('lesson') +
      assignments.completed * itemWeight('assignment') +
      quizzes.completed * itemWeight('quiz');
    const requiredWeight =
      lessons.required * itemWeight('lesson') +
      assignments.required * itemWeight('assignment') +
      quizzes.required * itemWeight('quiz');
    const ratio: Ratio = {
      completedWeight,
      requiredWeight,
      percent: percentOf(completedWeight, requiredWeight),
    };
    return { breakdown, ratio };
  };

  const unclassifiedStageCount = stages.filter(
    (stage) => stage.classification === null,
  ).length;
  const full = sum(stages);
  const core =
    structure && unclassifiedStageCount === 0
      ? sum(stages.filter((stage) => stage.classification === 'main'))
      : null;

  const states = { completed: 0, available: 0, locked: 0, unknown: 0 };
  for (const stage of stages)
    states[stageStates.get(stage.stageId) ?? 'unknown']++;
  const unlocked = states.completed + states.available;

  const records = [...lessonRecords, ...submissionRecords];
  const verified = records.filter(
    (record) => record.verificationStatus === 'verified',
  ).length;

  return {
    version: structure ? { label: structure.label } : null,
    completion: { core: core?.breakdown ?? null, full: full.breakdown },
    weighted: {
      weightSource: 'default',
      core: core?.ratio ?? null,
      full: full.ratio,
    },
    stageUnlock: {
      total: stages.length,
      unlocked,
      percent: percentOf(unlocked, stages.length),
      states,
    },
    evidence: {
      bySource: {
        selfReport: lessonRecords.length,
        githubUrl: submissionRecords.length,
      },
      byVerification: {
        unverified: records.length - verified,
        verified,
      },
    },
    unclassifiedStageCount,
  };
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function createProgressStore(db: Database) {
  // The server must supply the verified learner identity. The version
  // structure is read as the API role; everything about the learner is read
  // as that learner under RLS, in one snapshot. Without withStages the stage
  // states (one access query per stage) are skipped: completion never reads
  // them.
  async function read(userId: string, withStages: boolean): Promise<Progress> {
    if (typeof userId !== 'string' || !uuid.test(userId))
      throw new Error('Invalid learner id.');
    return db.transaction(
      async (tx) => {
        const [row] = await tx
          .select({ result: sql<ProgressStructure | null>`result` })
          .from(sql`progress_read.version_structure() as result`);
        const structure = row?.result ?? null;
        if (!structure) {
          return calculateProgress({
            structure: null,
            lessonRecords: [],
            submissionRecords: [],
            stageStates: new Map(),
          });
        }

        const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
        await tx.execute(sql`set local role authenticated`);
        await tx.execute(
          sql`select set_config('request.jwt.claims', ${claims}, true)`,
        );
        const versionId = structure.versionId;
        const lessonRecords = await tx
          .select({
            stageId: sql<string>`stage_version_id`,
            itemId: sql<string>`content_item_id`,
            verificationStatus: sql<string>`verification_status`,
          })
          .from(sql`public.lesson_progress`)
          .where(sql`content_version_id = ${versionId}::uuid`);
        const submissionRecords = await tx
          .select({
            stageId: assignmentSubmissions.stageVersionId,
            itemId: assignmentSubmissions.contentItemId,
            verificationStatus: assignmentSubmissions.verificationStatus,
          })
          .from(assignmentSubmissions)
          .where(eq(assignmentSubmissions.contentVersionId, versionId));
        const stageStates: ProgressInput['stageStates'] = new Map();
        if (!withStages)
          return calculateProgress({
            structure,
            lessonRecords,
            submissionRecords,
            stageStates,
          });
        const completed = new Set(
          (
            await tx
              .select({ stageId: stageProgress.stageVersionId })
              .from(stageProgress)
              .where(
                and(
                  eq(stageProgress.contentVersionId, versionId),
                  eq(stageProgress.source, 'server'),
                  inArray(stageProgress.outcome, [
                    'completed_learning',
                    'completed_alternative',
                  ]),
                ),
              )
          ).map((progress) => progress.stageId),
        );
        for (const { stageId } of structure.stages) {
          stageStates.set(
            stageId,
            completed.has(stageId)
              ? 'completed'
              : await evaluateStageAccess(tx, userId, versionId, stageId),
          );
        }
        return calculateProgress({
          structure,
          lessonRecords,
          submissionRecords,
          stageStates,
        });
      },
      { isolationLevel: 'repeatable read' },
    );
  }
  return {
    get: (userId: string): Promise<Progress> => read(userId, true),
    // Only the Core and Full completion counts, with the same formula as
    // get (used by the certificate's 100% check).
    async completion(userId: string): Promise<Pick<Progress, 'completion'>> {
      const { completion } = await read(userId, false);
      return { completion };
    },
    // The published version's label and the Full Track completion percent,
    // with the same formula as get; null without a published version (used
    // by the milestone notifications, #38).
    async fullTrack(
      userId: string,
    ): Promise<{ version: string; percent: number | null } | null> {
      const { version, completion } = await read(userId, false);
      return version
        ? { version: version.label, percent: completion.full.percent }
        : null;
    },
  };
}
export type ProgressStore = ReturnType<typeof createProgressStore>;
