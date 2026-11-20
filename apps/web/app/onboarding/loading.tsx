import { content } from '../content';
import { PageContent } from '../page-content';
import { getPreferences } from '../server-preferences';

export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <PageContent page="onboarding">
      <p role="status">{content[locale].onboardingLoading}</p>
    </PageContent>
  );
}
