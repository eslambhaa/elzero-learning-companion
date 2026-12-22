// Client-safe roadmap stage helpers (#80). The client views import this
// module, so it holds only pure functions and static copy. Course data comes
// from the server pages as plain props.

export type StageClassification = 'main' | 'extra' | 'unknown';
export type StageSummary = {
  classification: StageClassification;
  /** The stated lesson count from the source; null when the stage is unknown. */
  lessonCount: number | null;
  /** The stated assignment count from the source; null when the stage is unknown. */
  assignmentCount: number | null;
};
export type StageGroup = {
  /** Source group key, or `<stage>.lessons-<a>-<b>` for lessons no group covers. */
  key: string;
  firstLesson: number;
  lastLesson: number;
  titleEn: string | null;
  titleAr: string | null;
  lessonCount: number;
  /** Assignments listed under this group. */
  assignmentCount: number;
  /** The key of the group's first lesson, looked up by rank, never built. */
  lessonKey: string | null;
  /** The group's assignments page on Elzero Web School. */
  assignmentsUrl: string | null;
  /** The group's assignments by position, linked on our site (#41). */
  assignments: StageAssignment[];
};
/** An assignment's key and stored titles; no task text. */
export type StageAssignment = {
  key: string;
  titleEn: string | null;
  titleAr: string | null;
};
export type StageDetail = StageSummary & {
  sourceUrl: string | null;
  retrievedOn: string | null;
  groups: StageGroup[];
};
export type StageFilter = 'all' | 'main' | 'extra';

const rank: Record<StageClassification, number> = {
  main: 0,
  extra: 1,
  unknown: 2,
};

/** The stage's classification, or 'unknown' when the summaries lack it. */
export function classificationOf(
  summaries: Readonly<Record<string, StageSummary>>,
  key: string,
): StageClassification {
  return Object.hasOwn(summaries, key)
    ? summaries[key]!.classification
    : 'unknown';
}

/**
 * Main stages by position, then Extra, then unclassified (#80 Q1). The
 * ordinal is the 1-based place in this order and does not change when the
 * list is filtered.
 */
export function orderStages<T extends { key: string; position: number }>(
  stages: readonly T[],
  summaries: Readonly<Record<string, StageSummary>>,
): Array<T & { classification: StageClassification; ordinal: number }> {
  return stages
    .map((stage) => ({
      ...stage,
      classification: classificationOf(summaries, stage.key),
    }))
    .sort(
      (a, b) =>
        rank[a.classification] - rank[b.classification] ||
        a.position - b.position,
    )
    .map((stage, index) => ({ ...stage, ordinal: index + 1 }));
}

/** Main or Extra hides the other class; unclassified stages always stay. */
export function filterStages<T extends { classification: StageClassification }>(
  stages: readonly T[],
  filter: StageFilter,
): T[] {
  return stages.filter(
    (stage) =>
      filter === 'all' ||
      stage.classification === 'unknown' ||
      stage.classification === filter,
  );
}

/** Unclassified stages are counted in All only. */
export function filterCounts(
  stages: readonly { classification: StageClassification }[],
): Record<StageFilter, number> {
  return {
    all: stages.length,
    main: stages.filter((stage) => stage.classification === 'main').length,
    extra: stages.filter((stage) => stage.classification === 'extra').length,
  };
}

/** The stage whose key equals the decoded route parameter, else null. */
export function resolveStageParam<T extends { key: string }>(
  stages: readonly T[],
  param: string,
): T | null {
  let key: string;
  try {
    key = decodeURIComponent(param);
  } catch {
    return null;
  }
  return stages.find((stage) => stage.key === key) ?? null;
}

// Stage keys to the design-token skill names (docs/design, color.skills).
const skills = new Map<string, string>([
  ['html', 'html'],
  ['css', 'css'],
  ['javascript', 'javascript'],
  ['reactjs', 'react'],
  ['command-line', 'cli'],
  ['jest', 'jest'],
  ['typescript', 'typescript'],
  ['sass', 'sass'],
]);

/** The `--skill-<name>` token name for a stage, or null for other stages. */
export function skillToken(stageKey: string): string | null {
  return skills.get(stageKey) ?? null;
}

// Stage keys to the CourseIcon names (apps/web/public/design).
const icons = new Map<string, string>([
  ['html', 'HTML'],
  ['css', 'CSS'],
  ['javascript', 'JavaScript'],
  ['reactjs', 'Reactjs'],
  ['command-line', 'Command Line'],
  ['jest', 'Jest'],
  ['typescript', 'TypeScript'],
  ['sass', 'SASS'],
]);

/** The CourseIcon name for a stage, or null when there is no icon. */
export function stageIconName(stageKey: string): string | null {
  return icons.get(stageKey) ?? null;
}

// One-line course descriptions copied from the Figma Roadmap frames (#80 Q2).
// They describe the course, not the learner. The Arabic JavaScript line ends
// with a left-to-right mark so that "ES6+" keeps its plus sign after the 6.
const descriptions = new Map<string, { en: string; ar: string }>([
  [
    'html',
    {
      en: 'Semantic web page structure and accessibility',
      ar: 'بناء هيكل صفحات الويب الدلالي والإتاحة',
    },
  ],
  [
    'css',
    {
      en: 'Styling and responsive layout with Flexbox & Grid',
      ar: 'التصميم والتخطيط المتجاوب Flexbox & Grid',
    },
  ],
  [
    'javascript',
    {
      en: 'Programming fundamentals, DOM, Async & ES6+',
      ar: 'البرمجة، DOM، Async وES6+\u200e',
    },
  ],
  [
    'reactjs',
    {
      en: 'Interactive interfaces with components and state',
      ar: 'بناء واجهات تفاعلية بالمكونات والحالة',
    },
  ],
  [
    'command-line',
    {
      en: 'Managing files and the terminal efficiently',
      ar: 'إدارة الملفات والطرفية بكفاءة',
    },
  ],
  [
    'jest',
    {
      en: 'Unit testing and code quality',
      ar: 'اختبار الوحدات وضمان جودة الكود',
    },
  ],
  [
    'typescript',
    {
      en: 'Static types for large-scale applications',
      ar: 'الأنواع الثابتة وتطوير تطبيقات واسعة',
    },
  ],
  [
    'sass',
    {
      en: 'Advanced CSS processing with variables and mixins',
      ar: 'معالجة CSS المتقدمة والمتغيرات والـ Mixins',
    },
  ],
]);

/** The stage's one-line description, or null for stages without one. */
export function stageDescription(
  stageKey: string,
  locale: 'en' | 'ar',
): string | null {
  return descriptions.get(stageKey)?.[locale] ?? null;
}

/** The stage title in the locale, falling back to the other language. */
export function stageTitle(
  stage: { titleAr: string | null; titleEn: string | null },
  locale: 'en' | 'ar',
): string {
  return (
    (locale === 'ar'
      ? (stage.titleAr ?? stage.titleEn)
      : (stage.titleEn ?? stage.titleAr)) ?? ''
  );
}
