import type { Locale } from '../preferences';
import { dashboardText } from './dashboard-copy';

// The dashboard header (#82a). In a module of its own so the waking panel
// (#179), a client component, renders it without pulling in the server view.
export function Header({
  locale,
  returning,
}: {
  locale: Locale;
  returning: boolean;
}) {
  const t = dashboardText[locale];
  return (
    <header className="dashboard-header">
      <div className="eyebrow">
        <span aria-hidden="true" />
        {t.eyebrow}
      </div>
      <h1>{returning ? t.greetingBack : t.greeting}</h1>
    </header>
  );
}

/** The dashboard header with the generic greeting (loading and signed out). */
export function DashboardHeader({ locale }: { locale: Locale }) {
  return <Header locale={locale} returning={false} />;
}
