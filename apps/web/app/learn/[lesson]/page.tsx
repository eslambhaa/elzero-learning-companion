import { getLesson } from '../../api-client';
import { getPreferences } from '../../server-preferences';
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
  const [{ locale }, result] = await Promise.all([
    getPreferences(),
    getLesson(key),
  ]);
  // The key remounts the view, so Focus Mode ends when the lesson changes.
  return <LessonView key={key} locale={locale} result={result} />;
}
