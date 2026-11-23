import type { LessonNote } from '@elzero/shared';

// The result of loading or saving a lesson note through the API client.
export type NoteError =
  | 'unauthenticated'
  | 'notFound'
  | 'locked'
  | 'invalid'
  | 'unavailable'
  | 'failed';
export type NoteResult =
  | { status: 'ok'; note: LessonNote }
  | { status: 'conflict'; note: LessonNote }
  | { status: NoteError };

export type NoteStatus =
  'saved' | 'unsaved' | 'saving' | 'failed' | 'offline' | 'conflict';

// A local draft is kept per learner and lesson until the server accepts it.
export type NoteDraft = { text: string; baseVersion: number; savedAt: string };

export const draftKey = (scope: string, lessonKey: string) =>
  `elzero-note-draft:${scope}:${lessonKey}`;

// Anything that is not a well-formed draft is ignored.
export function parseDraft(raw: string | null): NoteDraft | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const { text, baseVersion, savedAt } = value as Record<string, unknown>;
    if (
      typeof text !== 'string' ||
      typeof savedAt !== 'string' ||
      typeof baseVersion !== 'number' ||
      !Number.isInteger(baseVersion) ||
      baseVersion < 0
    )
      return null;
    return { text, baseVersion, savedAt };
  } catch {
    return null;
  }
}

// What to do with a stored draft when the server note is known: nothing,
// remove it (the server already has its text), put it in the editor and save
// it (it was based on the server's version), or open the conflict view.
export function restoreDecision(
  draft: NoteDraft | null,
  server: Pick<LessonNote, 'text' | 'version'>,
): 'none' | 'clear' | 'sync' | 'conflict' {
  if (!draft) return 'none';
  if (draft.text === server.text) return 'clear';
  return draft.baseVersion === server.version ? 'sync' : 'conflict';
}

// The starting text of a merge: the other device's text, a blank line, then
// this device's text. Both are kept for the learner to edit.
export const mergeText = (server: string, mine: string) =>
  `${server}\n\n${mine}`;

// The visible status. A conflict and a save in flight come first; otherwise
// the outcome of the last save attempt, then whether the editor has changes.
export function noteStatus({
  conflict,
  saving,
  offline,
  error,
  dirty,
}: {
  conflict: boolean;
  saving: boolean;
  offline: boolean;
  error: NoteResult['status'] | null;
  dirty: boolean;
}): NoteStatus {
  if (conflict) return 'conflict';
  if (saving) return 'saving';
  if (offline && dirty) return 'offline';
  // An unreachable API keeps unsaved text as a local draft. With no text
  // pending (a Review later save), it is a plain failure.
  if (error === 'unavailable') return dirty ? 'offline' : 'failed';
  if (error && error !== 'ok' && error !== 'conflict') return 'failed';
  return dirty ? 'unsaved' : 'saved';
}
