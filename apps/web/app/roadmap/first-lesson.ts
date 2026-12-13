import inventory from '../../../../content/front-end-development.inventory.json';

// The published content version is imported from this inventory, so a stage's
// first lesson is the inventory item of kind 'lesson' with the lowest position.
// Lesson keys differ per course (css.lesson-01, javascript.lesson-001), so the
// key is looked up, never built. Reading the first lesson from the database
// instead would need a migration (see #148). Call this on the server only: the
// inventory is too large for the client bundle.
const firstLessons = new Map<string, string>();
for (const course of inventory.courses) {
  let first: { itemKey: string; position: number } | undefined;
  for (const item of course.items) {
    if (item.kind !== 'lesson') continue;
    if (!first || item.position < first.position) first = item;
  }
  if (first) firstLessons.set(course.courseKey, first.itemKey);
}

/** The stage's first lesson key, or null when the stage has no lesson. */
export function firstLessonKey(stageKey: string): string | null {
  return firstLessons.get(stageKey) ?? null;
}

/** First lesson keys for the given stages; stages without a lesson are left out. */
export function firstLessonKeys(
  stageKeys: readonly string[],
): Record<string, string> {
  const keys: Record<string, string> = {};
  for (const stageKey of stageKeys) {
    const lessonKey = firstLessonKey(stageKey);
    if (lessonKey !== null) keys[stageKey] = lessonKey;
  }
  return keys;
}
