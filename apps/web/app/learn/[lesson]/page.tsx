import { getLesson, getLessonNote } from '../../api-client';
import { getPreferences } from '../../server-preferences';
import { getSignedInUserId } from '../../supabase-server';
import { reloadNote, saveNote } from './actions';
import { LessonView } from './lesson-view';

export default async function Lesson({
  params,
}: {
  params: Promise<{ lesson: string }>;
}) {
  const { lesson } = await params;
  let key = lesson;
  try {
    key = decodeURIComponent(lesson);
  } catch {
    // A malformed escape is passed on as-is and the API reports it as not found.
  }
  const [{ locale }, result, note, scope] = await Promise.all([
    getPreferences(),
    getLesson(key),
    getLessonNote(key),
    getSignedInUserId(),
  ]);
  // The key remounts the view, so Focus Mode ends when the lesson changes.
  // The scope keeps each learner's local note drafts apart.
  return (
    <LessonView
      key={key}
      locale={locale}
      result={result}
      note={note}
      scope={scope}
      actions={{ save: saveNote, reload: reloadNote }}
    />
  );
}
