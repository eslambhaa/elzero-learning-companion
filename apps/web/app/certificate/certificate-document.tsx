import {
  CERTIFICATE_UNOFFICIAL_AR,
  CERTIFICATE_UNOFFICIAL_EN,
  formatVerificationCode,
  type CertificateView,
} from '@elzero/shared';
import type { Locale } from '../preferences';
import { certificateText, templateParts } from './certificate-text';

// The product name is the same in both languages, so it is not a text key.
const product = 'Elzero Learning Companion';
// One document per page, and the component has no hooks (it renders with
// renderToStaticMarkup), so its title id is fixed.
const titleId = 'certificate-document-title';

// The issued, active certificate as a document (#127, 36b): what the print
// rules in styles.css keep on the page. It shows the app's own brand mark,
// never an Elzero Web School logo, and both unofficial sentences. Plain text
// only: no links or controls, because it is meant to be read on paper.
export function CertificateDocument({
  locale,
  certificate,
  verifyAddress,
}: {
  locale: Locale;
  certificate: CertificateView;
  verifyAddress: string;
}) {
  const t = certificateText[locale];
  const issued = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(certificate.issuedAt));
  const [verifyBefore, verifyAfter] = templateParts(
    t.documentVerifyAt,
    '{url}',
  );
  const arabic = (
    <p lang="ar" dir="rtl">
      {CERTIFICATE_UNOFFICIAL_AR}
    </p>
  );
  const english = (
    <p lang="en" dir="ltr">
      {CERTIFICATE_UNOFFICIAL_EN}
    </p>
  );
  return (
    <article className="certificate-document" aria-labelledby={titleId}>
      <p className="certificate-document-brand">
        <span className="brand-mark" aria-hidden="true">
          E
        </span>
        <span>{product}</span>
      </p>
      <h2 id={titleId} className="certificate-document-title">
        {t.documentTitle}
      </h2>
      <p className="certificate-document-presented">{t.documentPresented}</p>
      <p className="certificate-document-name">
        <bdi dir="auto">{certificate.printedName}</bdi>
      </p>
      <p className="certificate-document-reason">{t.documentReason}</p>
      <dl className="certificate-document-facts">
        <div>
          <dt>{t.issuedOn}</dt>
          <dd>{issued}</dd>
        </div>
        <div>
          <dt>{t.codeLabel}</dt>
          <dd>
            <bdi dir="ltr" className="mono">
              {formatVerificationCode(certificate.verificationCode)}
            </bdi>
          </dd>
        </div>
      </dl>
      <p className="certificate-document-verify">
        {verifyBefore}
        <bdi dir="ltr">{verifyAddress}</bdi>
        {verifyAfter}
      </p>
      <div className="certificate-attribution">
        {locale === 'ar' ? arabic : english}
        {locale === 'ar' ? english : arabic}
      </div>
    </article>
  );
}
