import { getRoadmap } from '../api-client';
import { pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { firstLessonKeys } from './first-lesson';
import { RoadmapView } from './roadmap-view';

export async function generateMetadata() {
  return pageMetadata('roadmap');
}
export default async function Roadmap() {
  const [{ locale }, result] = await Promise.all([
    getPreferences(),
    getRoadmap(),
  ]);
  const firstLessons = result.ok
    ? firstLessonKeys(result.data.stages.map((stage) => stage.key))
    : {};
  return (
    <RoadmapView locale={locale} result={result} firstLessons={firstLessons} />
  );
}
