import {
  getRewards,
  getRoadmap,
  getSavedPreferences,
  getStreak,
} from '../api-client';
import { stageTitle } from '../roadmap/stage-model';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import { achievementsText } from './achievements-copy';
import { AchievementsSignedOut, AchievementsView } from './achievements-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return {
    title: `${achievementsText[locale].title} | Elzero Learning Companion`,
  };
}

// The achievements page (#84a). Every request is read-only and the API decides
// the learner from the session. Signed out, nothing is read. Signed in, the
// four reads run together; the roadmap is reduced here to plain stage names,
// so the view never receives it.
export default async function Achievements() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  if (!signedIn) return <AchievementsSignedOut locale={locale} />;
  const [rewards, streak, saved, roadmap] = await Promise.all([
    getRewards(),
    getStreak(),
    getSavedPreferences(),
    getRoadmap(),
  ]);
  const stageNames: Record<string, string> = {};
  if (roadmap.ok)
    for (const stage of roadmap.data.stages) {
      const title = stageTitle(stage, locale);
      if (title) stageNames[stage.key] = title;
    }
  return (
    <AchievementsView
      locale={locale}
      rewards={rewards}
      streak={streak}
      timeZone={saved.ok ? saved.data.timeZone : null}
      timeZoneFailed={!saved.ok}
      stageNames={stageNames}
    />
  );
}
