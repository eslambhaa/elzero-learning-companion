import { Banner } from '@elzero/ui';
import { RetryButton } from './dashboard/retry-button';
import type { Locale } from './preferences';
import { wakingText } from './waking-copy';

// Some sections of a signed-in page failed while the server answered others
// (183c): the warning banner with "Try again" that the dashboard (#179) and
// the profile (#183) show under their header. Rendered right after the page
// header; the wrapper keeps the dashboard's busy style for the button.
export function PartialBanner({ locale }: { locale: Locale }) {
  return (
    <div className="dashboard-retry">
      <Banner tone="warning" action={<RetryButton locale={locale} />}>
        {wakingText[locale].partialNotice}
      </Banner>
    </div>
  );
}
