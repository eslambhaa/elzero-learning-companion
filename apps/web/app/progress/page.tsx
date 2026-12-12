import {
  getEta,
  getProgress,
  getReviewQueue,
  getWeeklySummary,
} from '../api-client';
import { EtaCard, ReviewBlock, WeeklyCard } from '../habits-blocks';
import { certificateText } from '../certificate/certificate-text';
import { habitsText } from '../habits-view';
import { MilestoneCelebration } from '../milestone-celebration';
import { PageContent, pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
export async function generateMetadata() {
  return pageMetadata('progress');
}
export default async function Progress() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  if (!signedIn)
    return (
      <PageContent page="progress">
        <p className="hint">{habitsText[locale].signIn}</p>
      </PageContent>
    );
  const [week, eta, review, progress] = await Promise.all([
    getWeeklySummary(),
    getEta(),
    getReviewQueue(),
    getProgress(),
  ]);
  return (
    <PageContent page="progress">
      <MilestoneCelebration
        percent={progress.ok ? progress.data.completion.full.percent : null}
        curriculum={progress.ok ? (progress.data.version?.label ?? null) : null}
        locale={locale}
      />
      <div className="habits-grid">
        <WeeklyCard result={week} locale={locale} />
        <EtaCard result={eta} locale={locale} />
        <ReviewBlock result={review} locale={locale} />
      </div>
      <p className="certificate-entry">
        <a href="/certificate" className="certificate-link">
          {certificateText[locale].fromProgress}
        </a>
      </p>
    </PageContent>
  );
}
