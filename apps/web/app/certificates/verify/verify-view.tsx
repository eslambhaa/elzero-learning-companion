import { AppIcon, Card, StatusBadge } from '@elzero/ui';
import type { CertificateVerifyResponse } from '@elzero/shared';
import type { Locale } from '../../preferences';
import { certificateText, withDate } from '../../certificate/certificate-text';

// One result per page, so a fixed id names the result card.
const headingId = 'certificate-verify-result';

export type VerifyResult =
  CertificateVerifyResponse | 'not_found' | 'rate_limited' | 'unavailable';

// The public result (#36, 36a): only the status, the name and the issue date
// (or the revocation date), and never the code or any account detail.
// `code` is the canonical code already in the page address, used only for
// the "Try again" link after a limit or an outage.
// #128 (36c): a shared link renders the same result with `kind="share"`: its
// own not-found text and a line that the holder shared it; `retryHref` then
// points "Try again" at the share address.
export function VerifyView({
  locale,
  result,
  code,
  kind = 'verify',
  retryHref,
}: {
  locale: Locale;
  result: VerifyResult;
  code?: string;
  kind?: 'verify' | 'share';
  retryHref?: string;
}) {
  const all = certificateText[locale];
  const t = all.verify;
  const retryTo = retryHref ?? (code ? `/certificates/verify/${code}` : null);
  const sharedBy = kind === 'share' && <p>{all.share.sharedBy}</p>;
  // The "service may be starting up" hint fits an outage only: a limit is
  // the visitor's own checks.
  const retry = (message: string, hint?: string) => (
    <>
      <p>{message}</p>
      {hint && <p>{hint}</p>}
      {retryTo && (
        <a
          href={retryTo}
          className="certificate-action certificate-action-primary"
        >
          {t.retry}
        </a>
      )}
    </>
  );
  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(new Date(iso));
  const body = () => {
    if (result === 'not_found')
      return <p>{kind === 'share' ? all.share.notFound : t.notFound}</p>;
    if (result === 'rate_limited') return retry(t.rateLimited);
    if (result === 'unavailable') return retry(t.unavailable, t.retryHint);
    if (result.status === 'revoked')
      return (
        <>
          <p className="certificate-row">
            <span className="certificate-row-label">{t.status}</span>
            <StatusBadge tone="danger">
              <AppIcon name="warn" size={16} />
              {t.revoked}
            </StatusBadge>
          </p>
          <p>{withDate(t.revokedOn, date(result.revokedAt))}</p>
          {sharedBy}
        </>
      );
    return (
      <>
        <p className="certificate-row">
          <span className="certificate-row-label">{t.status}</span>
          <StatusBadge tone="success">
            <AppIcon name="check" size={16} />
            {t.valid}
          </StatusBadge>
        </p>
        <p className="certificate-row">
          <span className="certificate-row-label">{t.name}</span>
          <span className="certificate-row-value">
            <bdi dir="auto">{result.printedName}</bdi>
          </span>
        </p>
        <p className="certificate-row">
          <span className="certificate-row-label">{t.issuedOn}</span>
          <span className="certificate-row-value">{date(result.issuedAt)}</span>
        </p>
        <p>{t.issuedBy}</p>
        {sharedBy}
      </>
    );
  };
  return (
    <Card
      aria-labelledby={headingId}
      className="certificate-card certificate-verify"
    >
      <h2 id={headingId} className="certificate-heading">
        <AppIcon name="search" size={18} />
        {t.resultTitle}
      </h2>
      {body()}
      <hr className="certificate-divider" />
      <p className="certificate-privacy">
        <AppIcon name="lock" size={16} />
        {t.privacy}
      </p>
      <p className="hint certificate-note">{all.unofficial}</p>
      <a href="/certificates/verify" className="certificate-action">
        {t.another}
      </a>
    </Card>
  );
}
