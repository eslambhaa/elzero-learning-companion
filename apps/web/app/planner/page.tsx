import { getStudyToday } from '../api-client';
import { pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { reloadToday, sendTimerAction, startTimer } from './actions';
import { PlannerView } from './planner-view';

export async function generateMetadata() {
  return pageMetadata('planner');
}
export default async function Planner() {
  const [{ locale }, today] = await Promise.all([
    getPreferences(),
    getStudyToday(),
  ]);
  return (
    <PlannerView
      locale={locale}
      initial={today}
      actions={{
        start: startTimer,
        send: sendTimerAction,
        reload: reloadToday,
      }}
    />
  );
}
