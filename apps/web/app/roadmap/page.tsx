import { getRoadmap } from '../api-client';
import { pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { RoadmapView } from './roadmap-view';

export async function generateMetadata() {
  return pageMetadata('roadmap');
}
export default async function Roadmap() {
  const [{ locale }, result] = await Promise.all([
    getPreferences(),
    getRoadmap(),
  ]);
  return <RoadmapView locale={locale} result={result} />;
}
