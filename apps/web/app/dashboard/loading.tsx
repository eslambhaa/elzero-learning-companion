import { habitsText } from '../habits-view';
import { getPreferences } from '../server-preferences';
import { DashboardHeader } from './dashboard-view';

// The dashboard header with a status line, and quiet placeholders in the
// grid's shape (the hero and five cards). They do not animate.
export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <section className="page-content dashboard-page">
      <DashboardHeader locale={locale} />
      <p role="status">{habitsText[locale].loading}</p>
      <div className="dashboard-grid" aria-hidden="true">
        <div className="dashboard-placeholder dashboard-placeholder-hero" />
        <div className="dashboard-placeholder" />
        <div className="dashboard-placeholder" />
        <div className="dashboard-placeholder" />
        <div className="dashboard-placeholder" />
        <div className="dashboard-placeholder" />
      </div>
    </section>
  );
}
