'use client';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  AppIcon,
  Banner,
  Button,
  Card,
  ModalDialog,
  StatusBadge,
} from '@elzero/ui';
import {
  PRINTED_NAME_MAX,
  formatVerificationCode,
  printedNameSchema,
  type CertificateMeResponse,
} from '@elzero/shared';
import type { Locale } from '../preferences';
import { CertificateDocument } from './certificate-document';
import {
  certificateText,
  withDate,
  type CertificateErrorKey,
} from './certificate-text';
import { certificateVerifyAddress, printCertificate } from './print';

export type CertificateActions = {
  // Resolves to an error kind, or null once the certificate is issued.
  issue: (printedName: unknown) => Promise<string | null>;
};

const printedNameMax = PRINTED_NAME_MAX;
const errorKeys: CertificateErrorKey[] = [
  'not_eligible',
  'invalid_request',
  'rate_limited',
  'unavailable',
];
const errorKeyOf = (value: string): CertificateErrorKey =>
  errorKeys.find((key) => key === value) ?? 'error';

// The learner's certificate (#36, 36a): locked below 100% Full Track, a name
// form and a confirm step when eligible, and the issued summary. The API
// decides every state; this only shows it and forwards the typed name.
// #127 (36b): an active certificate also shows the printable document and a
// Download PDF button that opens the browser's print window.
export function CertificateView({
  locale,
  me,
  actions,
}: {
  locale: Locale;
  // GET /v1/certificates/me, or null when that fetch failed.
  me: CertificateMeResponse | null;
  actions: CertificateActions;
}) {
  const t = certificateText[locale];
  const number = locale === 'ar' ? 'ar-EG' : 'en';
  const id = useId();
  const router = useRouter();
  const [name, setName] = useState(
    me?.state === 'eligible' ? (me.suggestedName ?? '') : '',
  );
  const [nameError, setNameError] = useState(false);
  const [confirmName, setConfirmName] = useState<string | null>(null);
  const [error, setError] = useState<CertificateErrorKey | null>(null);
  const [copyState, setCopyState] = useState<'copied' | 'failed' | null>(null);
  const [justIssued, setJustIssued] = useState(false);
  // How many Download presses in a row found no print window (0: none yet).
  // The count keys the message, so each press announces it again.
  const [printNotice, setPrintNotice] = useState(0);
  // The server render has no origin, so it prints the path; the absolute
  // address replaces it after mount, before anyone can print.
  const [verifyAddress, setVerifyAddress] = useState(() =>
    certificateVerifyAddress(null),
  );
  const [pending, start] = useTransition();
  const statusHeading = useRef<HTMLHeadingElement>(null);
  const messages = useRef<HTMLDivElement>(null);

  // After issuing, the page re-renders as issued: focus its status heading.
  useEffect(() => {
    if (justIssued && me?.state === 'issued') statusHeading.current?.focus();
  }, [justIssued, me]);
  useEffect(() => {
    if (error) messages.current?.focus();
  }, [error]);
  useEffect(() => {
    setVerifyAddress(certificateVerifyAddress(window.location.origin));
  }, []);

  const date = (iso: string) =>
    new Intl.DateTimeFormat(number, {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(new Date(iso));

  const unofficial = <p className="hint certificate-note">{t.unofficial}</p>;

  if (!me)
    return (
      <>
        <Banner tone="warning">{t.error}</Banner>
        {unofficial}
      </>
    );

  if (me.state === 'locked') {
    const percent =
      me.fullTrackPercent === null
        ? t.notAvailable
        : // Rounded down, so 99.96% never reads as 100% while locked.
          new Intl.NumberFormat(number, {
            style: 'percent',
            maximumFractionDigits: 1,
          }).format(Math.floor(me.fullTrackPercent * 10 + 1e-9) / 1000);
    return (
      <Card
        className="certificate-card certificate-locked"
        aria-labelledby={`${id}-locked`}
      >
        <h2 id={`${id}-locked`} className="certificate-heading">
          <span className="certificate-icon-tile">
            <AppIcon name="lock" size={22} />
          </span>
          {t.lockedTitle}
        </h2>
        <p className="certificate-row">
          <span className="certificate-row-label">{t.lockedPercent}</span>
          <bdi className="certificate-row-value certificate-percent">
            <strong>{percent}</strong>
          </bdi>
        </p>
        <p>{t.coreOnly}</p>
        <p className="hint">{t.quizzesLater}</p>
        <a href="/progress" className="certificate-action">
          {t.progressLink}
        </a>
        {unofficial}
      </Card>
    );
  }

  if (me.state === 'eligible') {
    const nameId = `${id}-name`;
    const describedBy = [
      `${id}-name-hint`,
      `${id}-name-final`,
      ...(nameError ? [`${id}-name-error`] : []),
    ].join(' ');
    const review = () => {
      const parsed = printedNameSchema.safeParse(name);
      setNameError(!parsed.success);
      setError(null);
      if (parsed.success) setConfirmName(parsed.data);
    };
    const confirm = () =>
      start(async () => {
        const printed = confirmName;
        if (printed === null) return;
        const result = await actions.issue(printed);
        setConfirmName(null);
        if (result) {
          setError(errorKeyOf(result));
          // A timed-out request may still have issued the certificate: a
          // fresh /me shows it as issued if so, and the issued heading then
          // takes focus. If it stays eligible, the error keeps focus.
          if (result === 'unavailable') {
            setJustIssued(true);
            router.refresh();
          }
          return;
        }
        setJustIssued(true);
        router.refresh();
      });
    return (
      <>
        <div className="certificate-messages" ref={messages} tabIndex={-1}>
          {error && <Banner tone="danger">{t.errors[error]}</Banner>}
        </div>
        <Card
          className="certificate-card certificate-eligible"
          aria-labelledby={`${id}-eligible`}
        >
          <h2 id={`${id}-eligible`} className="certificate-heading">
            <span className="certificate-icon-tile">
              <AppIcon name="check" size={22} />
            </span>
            {t.eligibleTitle}
          </h2>
          <p>{t.eligibleBody}</p>
          <form
            className="certificate-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              review();
            }}
          >
            <div className="field">
              <label htmlFor={nameId}>{t.nameLabel}</label>
              <input
                id={nameId}
                name="printedName"
                type="text"
                dir="auto"
                autoComplete="name"
                maxLength={printedNameMax}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (nameError) setNameError(false);
                }}
                aria-invalid={nameError || undefined}
                aria-describedby={describedBy}
              />
              <p className="hint" id={`${id}-name-hint`}>
                {t.nameHint}
              </p>
              <p className="hint" id={`${id}-name-final`}>
                {t.nameFinal}
              </p>
              {nameError && (
                <p
                  className="certificate-error"
                  id={`${id}-name-error`}
                  role="alert"
                >
                  {t.nameInvalid}
                </p>
              )}
            </div>
            <Button type="submit" disabled={pending}>
              {t.issue}
            </Button>
          </form>
          {unofficial}
        </Card>
        <ModalDialog
          open={confirmName !== null}
          onClose={() => {
            if (!pending) setConfirmName(null);
          }}
          title={t.confirmTitle}
          closeLabel={t.close}
          className="certificate-modal"
          describedBy={`${id}-confirm-name ${id}-confirm-final`}
        >
          {confirmName !== null && (
            <>
              <div id={`${id}-confirm-name`}>
                <p>{t.confirmName}:</p>
                <p className="certificate-confirm-name">
                  <bdi dir="auto">{confirmName}</bdi>
                </p>
              </div>
              <p id={`${id}-confirm-final`}>{t.nameFinal}</p>
              {unofficial}
              <div className="certificate-dialog-actions">
                <Button
                  variant="text"
                  onClick={() => setConfirmName(null)}
                  disabled={pending}
                  data-autofocus
                >
                  {t.back}
                </Button>
                <Button
                  onClick={confirm}
                  disabled={pending}
                  aria-busy={pending || undefined}
                >
                  {t.confirm}
                </Button>
              </div>
            </>
          )}
        </ModalDialog>
      </>
    );
  }

  const { certificate } = me;
  const active = certificate.status === 'active';
  const display = formatVerificationCode(certificate.verificationCode);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(display);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };
  const download = () => {
    const result = printCertificate(window);
    setPrintNotice((count) => (result === 'unsupported' ? count + 1 : 0));
  };
  // Label at the inline start, value at the inline end; both wrap below
  // 360px. The status chip carries text and an icon, never colour alone.
  // The labelled cards are written as <section> with Card's classes so the
  // label comes first in the opening tag.
  const summary = (
    <section
      aria-labelledby={`${id}-issued`}
      className="ui-card ui-card-surface certificate-card certificate-summary"
    >
      <h2
        id={`${id}-issued`}
        className="certificate-heading"
        ref={statusHeading}
        tabIndex={-1}
      >
        <AppIcon name="search" size={18} />
        {t.issuedTitle}
      </h2>
      <p className="certificate-row">
        <span className="certificate-row-label">{t.status}</span>
        <StatusBadge tone={active ? 'success' : 'danger'}>
          <AppIcon name={active ? 'check' : 'warn'} size={16} />
          {active ? t.valid : t.revoked}
        </StatusBadge>
      </p>
      {!active && certificate.revokedAt && (
        <p>{withDate(t.revokedOn, date(certificate.revokedAt))}</p>
      )}
      {!active && <p>{t.downloadRevoked}</p>}
      <p className="certificate-row">
        <span className="certificate-row-label">{t.name}</span>
        <span className="certificate-row-value">
          <bdi dir="auto">{certificate.printedName}</bdi>
        </span>
      </p>
      <p className="certificate-row">
        <span className="certificate-row-label">{t.issuedOn}</span>
        <span className="certificate-row-value">
          {date(certificate.issuedAt)}
        </span>
      </p>
      <div className="certificate-row certificate-row-stacked">
        <span className="certificate-row-label">{t.codeLabel}</span>
        <span className="certificate-code-row">
          <bdi dir="ltr" className="mono">
            {display}
          </bdi>
          <Button variant="text" aria-label={t.copyLabel} onClick={copy}>
            {t.copy}
          </Button>
        </span>
      </div>
      <p className="hint" aria-live="polite">
        {copyState === 'copied'
          ? t.copied
          : copyState === 'failed'
            ? t.copyFailed
            : ''}
      </p>
      <hr className="certificate-divider" />
      <p className="certificate-privacy">
        <AppIcon name="lock" size={16} />
        {t.publicShows}
      </p>
      <a
        href={`/certificates/verify/${certificate.verificationCode}`}
        className="certificate-action"
      >
        {t.openVerify}
      </a>
      {unofficial}
      <p className="hint">{t.deletion}</p>
    </section>
  );
  if (!active) return summary;
  return (
    <div className="certificate-layout">
      <CertificateDocument
        locale={locale}
        certificate={certificate}
        verifyAddress={verifyAddress}
      />
      <div className="certificate-side">
        {summary}
        <section
          aria-labelledby={`${id}-download`}
          className="ui-card ui-card-surface certificate-card certificate-download"
        >
          <h3 id={`${id}-download`} className="certificate-download-title">
            {t.downloadTitle}
          </h3>
          <Button onClick={download} aria-describedby={`${id}-download-hint`}>
            {t.download}
          </Button>
          <p className="hint" id={`${id}-download-hint`}>
            {t.downloadHint}
          </p>
          <p className="hint" aria-live="polite">
            {printNotice > 0 ? (
              <span key={printNotice}>{t.downloadUnsupported}</span>
            ) : (
              ''
            )}
          </p>
          <p className="hint">{t.publicAlways}</p>
        </section>
      </div>
    </div>
  );
}
