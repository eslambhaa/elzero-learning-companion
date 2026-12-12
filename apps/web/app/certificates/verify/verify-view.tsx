import { AppIcon, Card, StatusBadge } from '@elzero/ui';
import type { CertificateVerifyResponse } from '@elzero/shared';
import type { Locale } from '../../preferences';
import { certificateText, withDate } from '../../certificate/certificate-text';

export type VerifyResult =
  CertificateVerifyResponse | 'not_found' | 'rate_limited' | 'unavailable';

// The public result (#36, 36a): only the status, the name and the issue date
// (or the revocation date), and never the code or any account detail.
export function VerifyView({
  locale,
  result,
}: {
  locale: Locale;
  result: VerifyResult;
}) {
  const all = certificateText[locale];
  const t = all.verify;
  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(new Date(iso));
  const body = () => {
    if (result === 'not_found')
      return (
        <>
          <p>{t.notFound}</p>
          <a href="/certificates/verify" className="certificate-link">
            {t.another}
          </a>
        </>
      );
    if (result === 'rate_limited') return <p>{t.rateLimited}</p>;
    if (result === 'unavailable') return <p>{t.unavailable}</p>;
    if (result.status === 'revoked')
      return (
        <>
          <p className="certificate-status">
            <StatusBadge tone="danger">
              <AppIcon name="warn" size={16} />
              {t.revoked}
            </StatusBadge>
          </p>
          <p>{withDate(t.revokedOn, date(result.revokedAt))}</p>
        </>
      );
    return (
      <>
        <p className="certificate-status">
          <StatusBadge tone="success">
            <AppIcon name="check" size={16} />
            {t.valid}
          </StatusBadge>
        </p>
        <dl className="certificate-facts">
          <div>
            <dt>{t.name}</dt>
            <dd>
              <bdi dir="auto">{result.printedName}</bdi>
            </dd>
          </div>
          <div>
            <dt>{t.issuedOn}</dt>
            <dd>{date(result.issuedAt)}</dd>
          </div>
        </dl>
        <p>{t.issuedBy}</p>
      </>
    );
  };
  return (
    <Card className="certificate-card" aria-label={t.resultTitle}>
      <h2 className="certificate-heading">{t.resultTitle}</h2>
      {body()}
      <p className="hint certificate-note">{all.unofficial}</p>
      <p className="hint">{t.privacy}</p>
    </Card>
  );
}
