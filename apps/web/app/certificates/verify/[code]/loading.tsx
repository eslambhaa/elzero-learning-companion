import { getPreferences } from '../../../server-preferences';
import { certificateText } from '../../../certificate/certificate-text';
import { PageContent } from '../../../page-content';

// Shown while the lookup runs, for example while a sleeping API starts.
export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <PageContent page="certificateVerify">
      <div className="certificate-card certificate-verify">
        <p role="status">{certificateText[locale].verify.loading}</p>
      </div>
    </PageContent>
  );
}
