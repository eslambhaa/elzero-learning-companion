import { getEta, getReviewQueue, getWeeklySummary } from '../api-client';
import { EtaCard, ReviewBlock, WeeklyCard } from '../habits-blocks';
import { habitsText } from '../habits-view';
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
  const [week, eta, review] = await Promise.all([
    getWeeklySummary(),
    getEta(),
    getReviewQueue(),
  ]);
  return (
    <PageContent page="progress">
      <div className="habits-grid">
        <WeeklyCard result={week} locale={locale} />
        <EtaCard result={eta} locale={locale} />
        <ReviewBlock result={review} locale={locale} />
      </div>
    </PageContent>
  );
}
