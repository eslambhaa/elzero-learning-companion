import { getPreferences } from '../server-preferences';
import { PlannerHeader } from './planner-board';
import { plannerText } from './planner-copy';

// The planner header with a status line, and quiet placeholders in the
// cards' shape. They do not move.
export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <section className="page-content planner-page">
      <PlannerHeader locale={locale} />
      <p role="status">{plannerText[locale].loading}</p>
      <div className="planner-layout" aria-hidden="true">
        <div className="planner-main">
          <div className="planner-placeholder planner-placeholder-tall" />
          <div className="planner-placeholder" />
        </div>
        <div className="planner-side">
          <div className="planner-placeholder" />
          <div className="planner-placeholder" />
        </div>
      </div>
    </section>
  );
}
