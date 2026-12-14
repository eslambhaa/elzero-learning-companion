import { PageContent } from '../page-content';
import { getPreferences } from '../server-preferences';
import { communityText } from './community-text';

export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <PageContent page="community">
      <div className="community-card community-loading">
        <p role="status">{communityText[locale].loading}</p>
      </div>
    </PageContent>
  );
}
