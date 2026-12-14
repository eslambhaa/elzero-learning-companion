import { AppIcon } from '@elzero/ui';
import { certificateText } from '../../certificate/certificate-text';
import { content } from '../../content';
import { PageContent } from '../../page-content';
import { getPreferences } from '../../server-preferences';
import { VerifyForm } from './verify-form';

// Public: no sign-in, and a signed-in visitor sees the same page.
export async function generateMetadata() {
  const { locale } = await getPreferences();
  return {
    title: `${content[locale].certificateVerify} | Elzero Learning Companion`,
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}
export default async function VerifyCertificate() {
  const { locale } = await getPreferences();
  const t = certificateText[locale];
  return (
    <PageContent page="certificateVerify">
      <section
        aria-labelledby="certificate-verify-form-title"
        className="ui-card ui-card-surface certificate-card certificate-verify"
      >
        <h2 id="certificate-verify-form-title" className="certificate-heading">
          <AppIcon name="search" size={18} />
          {t.verify.title}
        </h2>
        <VerifyForm locale={locale} />
        <hr className="certificate-divider" />
        <p className="certificate-privacy">
          <AppIcon name="lock" size={16} />
          {t.verify.privacy}
        </p>
        <p className="hint certificate-note">{t.unofficial}</p>
      </section>
    </PageContent>
  );
}
