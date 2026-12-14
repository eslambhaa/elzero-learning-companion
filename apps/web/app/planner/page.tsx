import {
  getEta,
  getPlan,
  getReviewQueue,
  getSavedPreferences,
  getStudyToday,
  getWeeklySummary,
} from '../api-client';
import { pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import { reloadToday, sendTimerAction, startTimer } from './actions';
import { PlannerBoard, PlannerSignedOut } from './planner-board';
import { PlannerView } from './planner-view';

export async function generateMetadata() {
  return pageMetadata('planner');
}

// The planner page (#84b). Signed out, nothing is read. Signed in, the six
// reads run together; the timer island keeps its own server actions, which
// are the page's only writes.
export default async function Planner() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  if (!signedIn) return <PlannerSignedOut locale={locale} />;
  const [today, eta, plan, review, week, saved] = await Promise.all([
    getStudyToday(),
    getEta(),
    getPlan(),
    getReviewQueue(),
    getWeeklySummary(),
    getSavedPreferences(),
  ]);
  return (
    <PlannerBoard
      locale={locale}
      today={today}
      eta={eta}
      plan={plan}
      review={review}
      week={week}
      timeZone={saved.ok ? saved.data.timeZone : null}
      timeZoneFailed={!saved.ok}
      timer={
        <PlannerView
          locale={locale}
          initial={today}
          actions={{
            start: startTimer,
            send: sendTimerAction,
            reload: reloadToday,
          }}
        />
      }
    />
  );
}
