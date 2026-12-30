import inventory from '../../../../content/front-end-development.inventory.json';
import type {
  StageAssignment,
  StageClassification,
  StageDetail,
  StageGroup,
  StageSummary,
} from './stage-model';

// Server-only stage catalog (#80). The committed inventory is authoritative
// for source classification, stated counts and lesson groups; the roadmap API
// supplies the rest. Import this module only from the roadmap server pages:
// the inventory is too large for the client bundle.

const unknown: StageSummary = {
  classification: 'unknown',
  lessonCount: null,
  assignmentCount: null,
};
const sourceName = 'Elzero Web School';
const pad = (value: number) => String(value).padStart(2, '0');

function classify(label: string): StageClassification {
  return label === 'main' || label === 'extra' ? label : 'unknown';
}

/** Where an assignment sits, for its page and the review detail (#41). */
export type AssignmentEntry = {
  courseKey: string;
  groupKey: string;
  sourceUrl: string | null;
  siblings: StageAssignment[];
};

const details = new Map<string, StageDetail>();
const assignmentEntries = new Map<string, AssignmentEntry>();
for (const course of inventory.courses) {
  // Lessons by position: a group's first lesson is the Nth lesson, whatever
  // its key looks like (reactjs.lesson-07 sits at position 11).
  const lessons = course.items
    .filter((item) => item.kind === 'lesson')
    .sort((a, b) => a.position - b.position);
  // Each group's assignments by position: key and stored titles only.
  const listed = new Map<string, StageAssignment[]>();
  const grouped = course.items
    .filter(
      (item) =>
        item.kind === 'assignment' &&
        'assignmentGroupKey' in item &&
        item.assignmentGroupKey,
    )
    .sort((a, b) => a.position - b.position);
  for (const item of grouped) {
    const groupKey = (item as { assignmentGroupKey: string })
      .assignmentGroupKey;
    const list = listed.get(groupKey) ?? [];
    list.push({
      key: item.itemKey,
      titleEn: item.titleEn ?? null,
      titleAr: item.titleAr ?? null,
    });
    listed.set(groupKey, list);
  }
  for (const item of grouped) {
    const groupKey = (item as { assignmentGroupKey: string })
      .assignmentGroupKey;
    const sources = 'sources' in item ? item.sources : undefined;
    assignmentEntries.set(item.itemKey, {
      courseKey: course.courseKey,
      groupKey,
      sourceUrl: sources?.[0]?.url ?? null,
      siblings: listed.get(groupKey)!,
    });
  }
  const lessonKey = (rank: number) => lessons[rank - 1]?.itemKey ?? null;
  const uncovered = (first: number, last: number): StageGroup => ({
    key: `${course.courseKey}.lessons-${pad(first)}-${pad(last)}`,
    firstLesson: first,
    lastLesson: last,
    titleEn: null,
    titleAr: null,
    lessonCount: last - first + 1,
    assignmentCount: 0,
    lessonKey: lessonKey(first),
    assignmentsUrl: null,
    assignments: [],
  });

  const groups: StageGroup[] = [];
  let covered = 0;
  for (const group of [...course.assignmentGroups].sort(
    (a, b) => a.position - b.position,
  )) {
    // Lessons that no group covers get a row of their own.
    if (group.firstLesson > covered + 1)
      groups.push(uncovered(covered + 1, group.firstLesson - 1));
    groups.push({
      key: group.groupKey,
      firstLesson: group.firstLesson,
      lastLesson: group.lastLesson,
      titleEn: group.titleEn ?? null,
      titleAr: group.titleAr ?? null,
      lessonCount: group.lastLesson - group.firstLesson + 1,
      assignmentCount: listed.get(group.groupKey)?.length ?? 0,
      lessonKey: lessonKey(group.firstLesson),
      assignmentsUrl: group.sources[0]?.url ?? null,
      assignments: listed.get(group.groupKey) ?? [],
    });
    covered = Math.max(covered, group.lastLesson);
  }
  if (lessons.length > covered)
    groups.push(uncovered(covered + 1, lessons.length));

  const source = course.sources.find(
    (entry) => entry.sourceName === sourceName,
  );
  details.set(course.courseKey, {
    classification: classify(course.sourceLabel),
    lessonCount: course.lessonCount,
    assignmentCount: course.assignmentCount,
    sourceUrl: source?.url ?? null,
    retrievedOn: source?.retrievedOn ?? null,
    groups,
  });
}

/** Classification and stated counts; an unknown key is unclassified. */
export function stageSummary(stageKey: string): StageSummary {
  const detail = details.get(stageKey);
  if (!detail) return { ...unknown };
  return {
    classification: detail.classification,
    lessonCount: detail.lessonCount,
    assignmentCount: detail.assignmentCount,
  };
}

/** One summary per requested stage key, unknown keys included. */
export function stageSummaries(
  stageKeys: readonly string[],
): Record<string, StageSummary> {
  const summaries: Record<string, StageSummary> = Object.create(null);
  for (const key of stageKeys) summaries[key] = stageSummary(key);
  return { ...summaries };
}

// Stages whose placement test is written, reviewed by the owner and stored in
// the private question bank (#41). The bank is not readable from the web, so
// this list is the only thing that shows the link: add a stage here in the
// release that publishes its test. The questions never go in this repository.
const placementStages: ReadonlySet<string> = new Set([
  'html',
  'css',
  'javascript',
  'reactjs',
]);

/** Whether the stage has a published placement test to link to. */
export function hasPlacementTest(stageKey: string): boolean {
  return placementStages.has(stageKey);
}

/** The stage's source and lesson groups, or null when the inventory lacks it. */
export function stageDetail(stageKey: string): StageDetail | null {
  const detail = details.get(stageKey);
  return detail ? structuredClone(detail) : null;
}

/**
 * The group whose range holds a lesson's 1-based rank in its course (#81),
 * or null for an unknown stage or a rank outside every group.
 */
export function lessonGroup(
  stageKey: string,
  number: number,
): StageGroup | null {
  if (!Number.isInteger(number) || number < 1) return null;
  const group = details
    .get(stageKey)
    ?.groups.find(
      (entry) => entry.firstLesson <= number && number <= entry.lastLesson,
    );
  return group ? structuredClone(group) : null;
}

/**
 * An assignment's course, group, elzero.org page and the other assignments of
 * its group (#41), or null for any other key. Returns a copy.
 */
export function assignmentEntry(key: string): AssignmentEntry | null {
  const entry =
    typeof key === 'string' ? assignmentEntries.get(key) : undefined;
  return entry ? structuredClone(entry) : null;
}
