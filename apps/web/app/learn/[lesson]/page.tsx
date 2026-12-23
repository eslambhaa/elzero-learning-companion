import { accountMark } from '../../account-mark';
import { getLesson, getLessonNote } from '../../api-client';
import { allUnavailable } from '../../api-reachability';
import { lessonGroup } from '../../roadmap/stage-catalog';
import { getPreferences } from '../../server-preferences';
import { getSignedInUserId } from '../../supabase-server';
import { markLessonComplete, reloadNote, saveNote } from './actions';
import { LessonView, LessonWaking } from './lesson-view';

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
  if (scope !== null && allUnavailable([result]))
    return <LessonWaking locale={locale} />;
  // The group comes from the server-only catalog as a plain object, so the
  // client bundle never holds the course data behind it.
  const group = result.ok
    ? lessonGroup(result.data.course.key, result.data.lesson.number)
    : null;
  // The key remounts the view, so Focus Mode ends when the lesson changes,
  // and a new publication of the same key (a new instance, #187) starts over.
  // The scope keeps each learner's local note drafts apart; the account mark
  // lets the completion action refuse once the browser is someone else's.
  const instance = result.ok ? result.data.lesson.instance : undefined;
  return (
    <LessonView
      key={instance ? `${key}:${instance}` : key}
      locale={locale}
      result={result}
      note={note}
      scope={scope}
      account={scope ? accountMark(scope) : null}
      actions={{
        save: saveNote,
        reload: reloadNote,
        complete: markLessonComplete,
      }}
      group={group}
    />
  );
}
