import { getPreferences } from '../server-preferences';
import { achievementsText } from './achievements-copy';
import { AchievementsHeader } from './achievements-view';

// The achievements header with a status line, and quiet placeholders in the
// cards' shape. They do not move.
export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <section className="page-content achievements-page">
      <AchievementsHeader locale={locale} />
      <p role="status">{achievementsText[locale].loading}</p>
      <div className="achievements-grid" aria-hidden="true">
        <div className="achievements-placeholder achievements-badges" />
        <div className="achievements-side">
          <div className="achievements-placeholder" />
        </div>
        <div className="achievements-placeholder achievements-ledger-card" />
      </div>
    </section>
  );
}
