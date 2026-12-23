import {
  getEta,
  getProgress,
  getReviewQueue,
  getRoadmap,
  getWeeklySummary,
} from '../api-client';
import { allUnavailable, someFailed } from '../api-reachability';
import { pageMetadata } from '../page-content';
import { stageSummaries } from '../roadmap/stage-catalog';
import { getPreferences } from '../server-preferences';
import { ServerWaking } from '../server-waking';
import { getSignedIn } from '../supabase-server';
import { wakingText } from '../waking-copy';
import { progressText } from './progress-copy';
import {
  ProgressHeader,
  ProgressSignedOut,
  ProgressView,
} from './progress-view';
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
  if (allUnavailable([week, eta, review, progress, roadmap]))
    return (
      <ServerWaking
        pageClassName="page-content progress-page"
        header={<ProgressHeader locale={locale} />}
        text={{
          wakingTitle: wakingText[locale].wakingTitle,
          wakingBody: wakingText[locale].wakingBody,
          wakingAction: wakingText[locale].wakingAction,
          gaveUpTitle: wakingText[locale].gaveUpTitle,
          gaveUpBody: wakingText[locale].gaveUpBody,
          gaveUpAction: wakingText[locale].gaveUpAction,
          loadFailedTitle: progressText[locale].loadFailedTitle,
          loadFailedBody: progressText[locale].loadFailedBody,
        }}
        layout={{
          waiting: 'dashboard-waking-alone',
          alone: 'dashboard-waking-alone',
        }}
      />
    );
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
      retry={someFailed([week, eta, review, progress, roadmap])}
    />
  );
}
