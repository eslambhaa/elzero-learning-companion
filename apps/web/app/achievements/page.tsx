import {
  getMilestones,
  getRewards,
  getRoadmap,
  getSavedPreferences,
  getStreak,
} from '../api-client';
import { allUnavailable, someFailed } from '../api-reachability';
import { stageTitle } from '../roadmap/stage-model';
import { getPreferences } from '../server-preferences';
import { ServerWaking } from '../server-waking';
import { getSignedIn } from '../supabase-server';
import { wakingText } from '../waking-copy';
import { achievementsText } from './achievements-copy';
import {
  AchievementsHeader,
  AchievementsSignedOut,
  AchievementsView,
} from './achievements-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return {
    title: `${achievementsText[locale].title} | Elzero Learning Companion`,
  };
}

// The achievements page (#84a). Every request is read-only and the API decides
// the learner from the session. Signed out, nothing is read. Signed in, the
// five reads run together (#84c adds the milestone badges); the roadmap is
// reduced here to plain stage names, so the view never receives it.
export default async function Achievements() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  if (!signedIn) return <AchievementsSignedOut locale={locale} />;
  const [rewards, streak, saved, roadmap, milestones] = await Promise.all([
    getRewards(),
    getStreak(),
    getSavedPreferences(),
    getRoadmap(),
    getMilestones(),
  ]);
  if (allUnavailable([rewards, streak, saved, roadmap, milestones]))
    return (
      <ServerWaking
        pageClassName="page-content achievements-page"
        header={<AchievementsHeader locale={locale} />}
        text={{
          wakingTitle: wakingText[locale].wakingTitle,
          wakingBody: wakingText[locale].wakingBody,
          wakingAction: wakingText[locale].wakingAction,
          gaveUpTitle: wakingText[locale].gaveUpTitle,
          gaveUpBody: wakingText[locale].gaveUpBody,
          gaveUpAction: wakingText[locale].gaveUpAction,
          loadFailedTitle: achievementsText[locale].loadFailedTitle,
          loadFailedBody: achievementsText[locale].loadFailedBody,
        }}
        layout={{}}
      />
    );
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
      milestones={milestones}
      timeZone={saved.ok ? saved.data.timeZone : null}
      timeZoneFailed={!saved.ok}
      stageNames={stageNames}
      retry={someFailed([rewards, streak])}
    />
  );
}
