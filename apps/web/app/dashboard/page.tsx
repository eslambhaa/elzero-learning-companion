import {
  getNotificationPreferences,
  getNotifications,
  getPlan,
  getProgress,
  getReviewQueue,
  getSavedPreferences,
  getWeeklySummary,
} from '../api-client';
import { ContinueBlock, ReviewBlock, WeeklyCard } from '../habits-blocks';
import { dashboardBlocks } from '../habits-view';
import { MilestoneCelebration } from '../milestone-celebration';
import { PageContent, pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import { NotificationsCard } from './notifications-card';
import { ReleaseHistoryDialog } from './release-history';
export async function generateMetadata() {
  return pageMetadata('dashboard');
}
// Top review items shown on the Dashboard; the full list is on Progress.
const reviewOnDashboard = 3;
export default async function Dashboard() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  if (!signedIn) return <PageContent page="dashboard" />;
  const [plan, review, week, progress, noticePrefs, notices, saved] =
    await Promise.all([
      getPlan(),
      getReviewQueue(),
      getWeeklySummary(),
      getProgress(),
      getNotificationPreferences(),
      getNotifications(),
      getSavedPreferences(),
    ]);
  const returning = week.ok && week.data.returning === true;
  const blocks = {
    continue: (
      <ContinueBlock
        key="continue"
        result={plan}
        locale={locale}
        returning={returning}
      />
    ),
    review: (
      <ReviewBlock
        key="review"
        result={review}
        locale={locale}
        limit={reviewOnDashboard}
      />
    ),
    weekly: <WeeklyCard key="weekly" result={week} locale={locale} />,
  };
  return (
    <PageContent page="dashboard">
      <MilestoneCelebration
        percent={progress.ok ? progress.data.completion.full.percent : null}
        curriculum={progress.ok ? (progress.data.version?.label ?? null) : null}
        locale={locale}
      />
      <div className="habits-grid">
        {dashboardBlocks({ returning }).map((block) => blocks[block])}
        <NotificationsCard
          locale={locale}
          preferences={noticePrefs}
          notifications={notices}
          timeZone={saved.ok ? saved.data.timeZone : null}
        />
      </div>
      <ReleaseHistoryDialog locale={locale} />
    </PageContent>
  );
}
