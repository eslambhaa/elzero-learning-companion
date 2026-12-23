import { Heading } from '@elzero/ui';
import { getCertificate } from '../api-client';
import { allUnavailable } from '../api-reachability';
import { content } from '../content';
import { PageContent, pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { ServerWaking } from '../server-waking';
import { getSignedIn } from '../supabase-server';
import { wakingText } from '../waking-copy';
import { issueAction } from './actions';
import { certificateText } from './certificate-text';
import { CertificateView } from './certificate-view';
import { certificateWakingText } from './waking-copy';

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
  // The API is unreachable (usually starting): the shared waking panel (183c)
  // under the page's heading, the eyebrow, title and lead PageContent shows.
  if (allUnavailable([result])) {
    const page = content[locale];
    return (
      <ServerWaking
        pageClassName="page-content"
        header={
          <>
            <div className="eyebrow">
              <span aria-hidden="true" />
              {page.certificateLabel}
            </div>
            <Heading>{page.certificate}</Heading>
            <p>{page.certificateDescription}</p>
          </>
        }
        text={{
          wakingTitle: wakingText[locale].wakingTitle,
          wakingBody: wakingText[locale].wakingBody,
          wakingAction: wakingText[locale].wakingAction,
          gaveUpTitle: wakingText[locale].gaveUpTitle,
          gaveUpBody: wakingText[locale].gaveUpBody,
          gaveUpAction: wakingText[locale].gaveUpAction,
          loadFailedTitle: certificateWakingText[locale].loadFailedTitle,
          loadFailedBody: certificateWakingText[locale].loadFailedBody,
        }}
        layout={{}}
      />
    );
  }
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
