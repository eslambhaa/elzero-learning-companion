import Link from 'next/link';
import { getSavedPreferences } from '../api-client';
import { content } from '../content';
import { PageContent, pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import { OnboardingForm } from './onboarding-form';

export async function generateMetadata() {
  return pageMetadata('onboarding');
}
export default async function Onboarding() {
  const { locale, theme } = await getPreferences();
  const t = content[locale];
  if (!(await getSignedIn())) {
    return (
      <PageContent page="onboarding">
        <p>{t.onboardingSignedOut}</p>
        <div className="actions">
          <Link className="button" href="/login?next=/onboarding">
            {t.signIn}
          </Link>
          <Link href="/#courses">
            {locale === 'ar'
              ? 'استعرض ملخص الكورسات'
              : 'Explore the course preview'}
          </Link>
        </div>
      </PageContent>
    );
  }
  const saved = await getSavedPreferences();
  // Without the saved values, no form is shown so guesses cannot overwrite them.
  if (!saved.ok) {
    return (
      <PageContent page="onboarding">
        <div className="alert" role="alert">
          {t.onboardingLoadFailed}
        </div>
        <div className="actions">
          <a className="button" href="/onboarding">
            {t.tryAgain}
          </a>
          <Link href="/roadmap">{t.skipForNow}</Link>
        </div>
      </PageContent>
    );
  }
  return (
    <PageContent page="onboarding">
      <OnboardingForm
        t={t}
        saved={saved.data}
        locale={locale}
        theme={theme}
        timeZones={Intl.supportedValuesOf('timeZone')}
      />
    </PageContent>
  );
}
