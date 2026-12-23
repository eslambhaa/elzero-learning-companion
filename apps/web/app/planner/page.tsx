import {
  getEta,
  getPlan,
  getReviewSchedule,
  getSavedPreferences,
  getStudyToday,
  getWeek,
  getWeeklySummary,
} from '../api-client';
import { allUnavailable, someFailed } from '../api-reachability';
import { pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { ServerWaking } from '../server-waking';
import { getSignedIn } from '../supabase-server';
import { wakingText } from '../waking-copy';
import { reloadToday, sendTimerAction, startTimer } from './actions';
import { PlannerBoard, PlannerHeader, PlannerSignedOut } from './planner-board';
import { plannerText } from './planner-copy';
import { PlannerView } from './planner-view';

export async function generateMetadata() {
  return pageMetadata('planner');
}

// The planner page (#84b, #84c). Signed out, nothing is read. Signed in, the
// seven reads run together; the timer island keeps its own server actions,
// and the week plan form and the review actions use ./actions, the page's
// only writes. When every read failed as unavailable (the free API is
// usually starting), the shared waking panel (183c) stands in for the board;
// when only some card failed, a banner offers "Try again". The saved
// preferences count only for the panel (the review card notes the zone).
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
  if (allUnavailable([today, eta, plan, review, week, saved, weekPlan]))
    return (
      <ServerWaking
        pageClassName="page-content planner-page"
        header={<PlannerHeader locale={locale} />}
        text={{
          wakingTitle: wakingText[locale].wakingTitle,
          wakingBody: wakingText[locale].wakingBody,
          wakingAction: wakingText[locale].wakingAction,
          gaveUpTitle: wakingText[locale].gaveUpTitle,
          gaveUpBody: wakingText[locale].gaveUpBody,
          gaveUpAction: wakingText[locale].gaveUpAction,
          loadFailedTitle: plannerText[locale].loadFailedTitle,
          loadFailedBody: plannerText[locale].loadFailedBody,
        }}
        layout={{}}
      />
    );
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
      retry={someFailed([today, eta, plan, review, week, weekPlan])}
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
