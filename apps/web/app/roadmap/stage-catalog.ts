import inventory from '../../../../content/front-end-development.inventory.json';
import type {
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

const details = new Map<string, StageDetail>();
for (const course of inventory.courses) {
  // Lessons by position: a group's first lesson is the Nth lesson, whatever
  // its key looks like (reactjs.lesson-07 sits at position 11).
  const lessons = course.items
    .filter((item) => item.kind === 'lesson')
    .sort((a, b) => a.position - b.position);
  const listed = new Map<string, number>();
  for (const item of course.items)
    if ('assignmentGroupKey' in item && item.assignmentGroupKey)
      listed.set(
        item.assignmentGroupKey,
        (listed.get(item.assignmentGroupKey) ?? 0) + 1,
      );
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
      assignmentCount: listed.get(group.groupKey) ?? 0,
      lessonKey: lessonKey(group.firstLesson),
      assignmentsUrl: group.sources[0]?.url ?? null,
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
