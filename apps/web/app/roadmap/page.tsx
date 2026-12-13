import { getRoadmap } from '../api-client';
import { pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { stageSummaries } from './stage-catalog';
import { RoadmapView } from './roadmap-view';

export async function generateMetadata() {
  return pageMetadata('roadmap');
}
export default async function Roadmap() {
  const [{ locale }, result] = await Promise.all([
    getPreferences(),
    getRoadmap(),
  ]);
  // The inventory stays on the server; the view gets plain summaries.
  const summaries = result.ok
    ? stageSummaries(result.data.stages.map((stage) => stage.key))
    : {};
  return <RoadmapView locale={locale} result={result} summaries={summaries} />;
}
