import {
  foreignKey,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  unique,
} from 'drizzle-orm/pg-core';

type SkillScope = {
  inventory: { trackKey: string; courseKey: string; snapshotOn: string };
  skills: { key: string; outcome: string; lessonKeys: string[] }[];
};

type RubricCriterion = {
  key: string;
  observation: string;
  observationEn?: string;
  checks?: { kind: string }[];
  person?: string;
};

const placementPrivate = pgSchema('placement_private');

// Owner-side definitions only. Checks, RLS and guards live in migration 0006.
export const assessmentRevisions = placementPrivate.table(
  'assessment_revisions',
  {
    assessmentKey: text('assessment_key').notNull(),
    revision: integer('revision').notNull(),
    skillScope: jsonb('skill_scope').$type<SkillScope>().notNull(),
    reviewState: text('review_state', { enum: ['draft', 'reviewed'] })
      .notNull()
      .default('draft'),
  },
  (table) => [primaryKey({ columns: [table.assessmentKey, table.revision] })],
);

export const questionRevisions = placementPrivate.table(
  'question_revisions',
  {
    questionKey: text('question_key').notNull(),
    revision: integer('revision').notNull(),
    kind: text('kind', { enum: ['theory', 'practical'] }).notNull(),
    skillKeys: text('skill_keys').array().notNull(),
    prompt: text('prompt').notNull(),
    // The English text of an Arabic prompt (migration 0046).
    promptEn: text('prompt_en'),
    expectedAnswer: text('expected_answer'),
    rubric: jsonb('rubric').$type<RubricCriterion[]>(),
  },
  (table) => [primaryKey({ columns: [table.questionKey, table.revision] })],
);

export const assessmentQuestions = placementPrivate.table(
  'assessment_questions',
  {
    assessmentKey: text('assessment_key').notNull(),
    assessmentRevision: integer('assessment_revision').notNull(),
    position: integer('position').notNull(),
    questionKey: text('question_key').notNull(),
    questionRevision: integer('question_revision').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.assessmentKey, table.assessmentRevision, table.position],
    }),
    unique().on(
      table.assessmentKey,
      table.assessmentRevision,
      table.questionKey,
    ),
    foreignKey({
      columns: [table.assessmentKey, table.assessmentRevision],
      foreignColumns: [
        assessmentRevisions.assessmentKey,
        assessmentRevisions.revision,
      ],
    }),
    foreignKey({
      columns: [table.questionKey, table.questionRevision],
      foreignColumns: [
        questionRevisions.questionKey,
        questionRevisions.revision,
      ],
    }),
  ],
);
