import { PageContent } from '../page-content';
import { getPreferences } from '../server-preferences';
import { certificateText } from './certificate-text';

export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <PageContent page="certificate">
      <div className="certificate-card certificate-loading">
        <p role="status">{certificateText[locale].loading}</p>
      </div>
    </PageContent>
  );
}
