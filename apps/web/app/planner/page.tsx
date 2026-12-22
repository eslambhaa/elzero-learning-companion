import {
  getEta,
  getPlan,
  getReviewSchedule,
  getSavedPreferences,
  getStudyToday,
  getWeek,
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

// The planner page (#84b, #84c). Signed out, nothing is read. Signed in, the
// seven reads run together; the timer island keeps its own server actions,
// and the week plan form and the review actions use ./actions, the page's
// only writes.
export default async function Planner() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  if (!signedIn) return <PlannerSignedOut locale={locale} />;
  const [today, eta, plan, review, week, saved, weekPlan] = await Promise.all([
    getStudyToday(),
    getEta(),
    getPlan(),
    getReviewSchedule(),
    getWeeklySummary(),
    getSavedPreferences(),
    getWeek(),
  ]);
  return (
    <PlannerBoard
      locale={locale}
      today={today}
      eta={eta}
      plan={plan}
      review={review}
      week={week}
      weekPlan={weekPlan}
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
