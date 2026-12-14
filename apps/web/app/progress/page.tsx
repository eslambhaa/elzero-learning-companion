import {
  getEta,
  getProgress,
  getReviewQueue,
  getRoadmap,
  getWeeklySummary,
} from '../api-client';
import { pageMetadata } from '../page-content';
import { stageSummaries } from '../roadmap/stage-catalog';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import { ProgressSignedOut, ProgressView } from './progress-view';
export async function generateMetadata() {
  return pageMetadata('progress');
}
// Every request is read-only. The stage catalog is read here, on the server,
// so only plain summaries reach the view.
export default async function Progress() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  if (!signedIn) return <ProgressSignedOut locale={locale} />;
  const [week, eta, review, progress, roadmap] = await Promise.all([
    getWeeklySummary(),
    getEta(),
    getReviewQueue(),
    getProgress(),
    getRoadmap(),
  ]);
  const summaries = roadmap.ok
    ? stageSummaries(roadmap.data.stages.map((stage) => stage.key))
    : {};
  return (
    <ProgressView
      locale={locale}
      week={week}
      eta={eta}
      review={review}
      progress={progress}
      roadmap={roadmap}
      summaries={summaries}
    />
  );
}
