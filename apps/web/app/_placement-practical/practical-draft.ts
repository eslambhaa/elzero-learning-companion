import {
  PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH,
  type PlacementPracticalResponse,
} from '@elzero/shared';

// The unsent practical answers, kept in this browser so that closing or
// reloading the page loses nothing (#41). They never leave the device before
// Send, and go once the answers are sent. The key holds the attempt's id: an
// attempt is readable by its own learner only. Storage can be full or blocked
// (private mode), so no function here throws.

type Question = PlacementPracticalResponse['questions'][number];
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;

export const practicalDraftKey = (attemptId: string) =>
  `elzero-placement-practical:${attemptId}`;

/** The kept text of the attempt's own tasks; anything else reads as none. */
export function readPracticalDraft(
  storage: Store,
  attemptId: string,
  questions: Question[],
): Record<string, string> {
  try {
    const stored: unknown = JSON.parse(
      storage?.getItem(practicalDraftKey(attemptId)) ?? 'null',
    );
    if (typeof stored !== 'object' || stored === null) return {};
    const texts = new Map<string, unknown>(Object.entries(stored));
    return Object.fromEntries(
      questions.flatMap(({ questionKey }) => {
        const text = texts.get(questionKey);
        return typeof text === 'string'
          ? [
              [
                questionKey,
                text.slice(0, PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH),
              ],
            ]
          : [];
      }),
    );
  } catch {
    return {};
  }
}

/** True when the browser kept the text. */
export function writePracticalDraft(
  storage: Store,
  attemptId: string,
  answers: Record<string, string>,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(practicalDraftKey(attemptId), JSON.stringify(answers));
    return true;
  } catch {
    return false;
  }
}

export function removePracticalDraft(storage: Store, attemptId: string) {
  try {
    storage?.removeItem(practicalDraftKey(attemptId));
  } catch {
    // Blocked storage kept nothing to remove.
  }
}
