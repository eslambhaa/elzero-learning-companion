import { getCertificate } from '../api-client';
import { PageContent, pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import { issueAction } from './actions';
import { certificateText } from './certificate-text';
import { CertificateView } from './certificate-view';

export async function generateMetadata() {
  return pageMetadata('certificate');
}
export default async function Certificate() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  const t = certificateText[locale];
  if (!signedIn)
    return (
      <PageContent page="certificate">
        <div className="certificate-signed-out">
          <p>{t.signIn}</p>
          <a
            href="/login?next=%2Fcertificate"
            className="certificate-action certificate-action-primary"
          >
            {t.signInLink}
          </a>
          <p className="hint certificate-note">{t.unofficial}</p>
        </div>
      </PageContent>
    );
  const result = await getCertificate();
  return (
    <PageContent page="certificate">
      <CertificateView
        locale={locale}
        me={result.ok ? result.data : null}
        actions={{ issue: issueAction }}
      />
    </PageContent>
  );
}
