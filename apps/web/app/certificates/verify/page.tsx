import { Card } from '@elzero/ui';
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
      <Card className="certificate-card" aria-label={t.verify.title}>
        <VerifyForm locale={locale} />
        <p className="hint certificate-note">{t.unofficial}</p>
        <p className="hint">{t.verify.privacy}</p>
      </Card>
    </PageContent>
  );
}
