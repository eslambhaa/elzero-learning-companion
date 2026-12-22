import type { Locale } from '../preferences';
import { ServerWaking } from '../server-waking';
import { dashboardText } from './dashboard-copy';
import { DashboardHeader } from './dashboard-header';

// The dashboard while the API is unreachable (#179). The panel and all its
// timing live in the shared ServerWaking (#183); this wrapper gives it the
// dashboard's header, copy, grid and five placeholders, so the markup is the
// same as before. The page renders it only after its sign-in check.
export function DashboardWaking({ locale }: { locale: Locale }) {
  const t = dashboardText[locale];
  return (
    <ServerWaking
      pageClassName="page-content dashboard-page"
      header={<DashboardHeader locale={locale} />}
      text={{
        wakingTitle: t.wakingTitle,
        wakingBody: t.wakingBody,
        wakingAction: t.wakingAction,
        gaveUpTitle: t.gaveUpTitle,
        gaveUpBody: t.gaveUpBody,
        gaveUpAction: t.gaveUpAction,
        loadFailedTitle: t.loadFailedTitle,
        loadFailedBody: t.loadFailedBody,
      }}
      layout={{ waiting: 'dashboard-grid', alone: 'dashboard-waking-alone' }}
      placeholders={[1, 2, 3, 4, 5].map((n) => (
        <div key={n} className="dashboard-placeholder" aria-hidden="true" />
      ))}
    />
  );
}
