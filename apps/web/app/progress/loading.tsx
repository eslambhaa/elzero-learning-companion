import { habitsText } from '../habits-view';
import { getPreferences } from '../server-preferences';
import { ProgressHeader } from './progress-view';

// The progress header with a status line, and quiet placeholders in the
// summary's shape. They do not animate.
export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <section className="page-content progress-page">
      <ProgressHeader locale={locale} />
      <p role="status">{habitsText[locale].loading}</p>
      <div className="progress-stats" aria-hidden="true">
        <div className="progress-placeholder" />
        <div className="progress-placeholder" />
        <div className="progress-placeholder" />
        <div className="progress-placeholder" />
      </div>
    </section>
  );
}
