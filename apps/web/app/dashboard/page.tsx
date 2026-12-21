import {
  getChallenges,
  getNotificationPreferences,
  getNotifications,
  getPlan,
  getProgress,
  getReviewQueue,
  getSavedPreferences,
  getStudyToday,
  getWeeklySummary,
} from '../api-client';
import { allUnavailable, someFailed } from '../api-reachability';
import { pageMetadata } from '../page-content';
import { firstLessonKey } from '../roadmap/first-lesson';
import { stageSummary } from '../roadmap/stage-catalog';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import { DashboardSignedOut, DashboardView } from './dashboard-view';
import { DashboardWaking } from './dashboard-waking';
import { NotificationsCard } from './notifications-card';
export async function generateMetadata() {
  return pageMetadata('dashboard');
}
// Every request is read-only. The stage catalog and the first lesson are
// resolved here, on the server, so the content data stays out of the client.
export default async function Dashboard() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  if (!signedIn) return <DashboardSignedOut locale={locale} />;
  const [
    plan,
    review,
    week,
    progress,
    today,
    noticePrefs,
    notices,
    saved,
    challenges,
  ] = await Promise.all([
    getPlan(),
    getReviewQueue(),
    getWeeklySummary(),
    getProgress(),
    getStudyToday(),
    getNotificationPreferences(),
    getNotifications(),
    getSavedPreferences(),
    getChallenges(),
  ]);
  // Every read unreachable: the API is most likely starting (#179). One
  // panel waits for it in the browser instead of a warning on every card.
  if (
    allUnavailable([
      plan,
      review,
      week,
      progress,
      today,
      noticePrefs,
      notices,
      saved,
      challenges,
    ])
  )
    return <DashboardWaking locale={locale} />;
  // The hero names the first planned course (#82 Q1).
  const first = plan.ok ? plan.data.items[0] : undefined;
  const hero = {
    stageKnown: first ? stageSummary(first.key).lessonCount !== null : false,
    firstLessonKey: first ? firstLessonKey(first.key) : null,
  };
  return (
    <DashboardView
      locale={locale}
      plan={plan}
      review={review}
      week={week}
      progress={progress}
      today={today}
      challenges={challenges}
      timeZone={saved.ok ? saved.data.timeZone : null}
      hero={hero}
      // Saved preferences only set the time zone; their failure is invisible.
      retry={someFailed([
        plan,
        review,
        week,
        progress,
        today,
        noticePrefs,
        notices,
        challenges,
      ])}
      notifications={
        <NotificationsCard
          locale={locale}
          preferences={noticePrefs}
          notifications={notices}
          timeZone={saved.ok ? saved.data.timeZone : null}
        />
      }
    />
  );
}
