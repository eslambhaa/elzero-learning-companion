'use client';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { unstable_rethrow, useRouter } from 'next/navigation';
import {
  AppIcon,
  Banner,
  Button,
  Card,
  ModalDialog,
  StatusBadge,
  Switch,
} from '@elzero/ui';
import {
  PRINTED_NAME_MAX,
  formatVerificationCode,
  printedNameSchema,
  type CertificateMeResponse,
} from '@elzero/shared';
import type { Locale } from '../preferences';
import { CertificateDocument } from './certificate-document';
import { setShareAction } from './actions';
import {
  certificateText,
  withDate,
  type CertificateErrorKey,
  type CertificateShareErrorKey,
} from './certificate-text';
import { certificateVerifyAddress, printCertificate } from './print';
import {
  answerApplies,
  certificateShareAddress,
  shareSwitchDisabled,
  shownShare,
  shownShareError,
  type LocalShare,
  type LocalShareError,
} from './share';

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
// Kinds an answer can carry ('unknown_unconfirmed' is only derived on the
// page, see shownShareError).
const shareErrorKeys: CertificateShareErrorKey[] = [
  'certificate_revoked',
  'certificate_not_issued',
  'certificate_share_stale',
  'certificate_share_changed',
  'rate_limited',
  'unavailable',
  'unknown',
];
const shareErrorKeyOf = (value: string): CertificateShareErrorKey =>
  shareErrorKeys.find((key) => key === value) ?? 'error';
// Round 5: the page no longer matches the signed-in account or the stored
// link. Nothing changed; the view says why and loads a fresh /me.
// Round 6: 'unknown' (the answer was lost, so the change may or may not have
// gone through) is a warning too and also loads a fresh /me. No state is
// guessed.
// #176: 'unknown_unconfirmed' (a fresh /me does not show the outcome of a
// lost answer yet) is a warning too.
const staleShareKeys: CertificateShareErrorKey[] = [
  'certificate_share_stale',
  'certificate_share_changed',
  'unknown',
  'unknown_unconfirmed',
];
const refreshShareKeys: CertificateShareErrorKey[] = [
  ...staleShareKeys,
  'certificate_not_issued',
];
// #176: when the first fresh /me after a lost answer does not show the
// outcome yet ('unknown_unconfirmed'), the page loads /me once more after
// this delay. It is longer than the web timeout (3000 ms in api-client.ts),
// so a write the API was still finishing has landed or been dropped by then.
const SHARE_RECHECK_MS = 5000;

// The learner's certificate (#36, 36a): locked below 100% Full Track, a name
// form and a confirm step when eligible, and the issued summary. The API
// decides every state; this only shows it and forwards the typed name.
// #127 (36b): an active certificate also shows the printable document and a
// Download PDF button that opens the browser's print window.
// #128 (36c): an issued certificate also has a public link switch (off by
// default) when /me carries `share`. Turning it off asks first; the view
// keeps the last confirmed state from the action's answer until a fresh /me
// arrives (round 2: the card shows right after issuing, without a reload).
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
  // The public link: undefined when /me has no `share` (no card). A change
  // made here is tied to the /me shown when it came back; a fresh /me from
  // router.refresh() replaces it (see shownShare).
  const [localShare, setLocalShare] = useState<LocalShare | null>(null);
  const share = shownShare(me, localShare);
  const shownMe = useRef(me);
  const [confirmOff, setConfirmOff] = useState(false);
  const [shareNotice, setShareNotice] = useState<'on' | 'off' | null>(null);
  // Round 6: an error is tied to the /me shown when it came back; a refresh
  // kind goes once fresh server data arrives (see shownShareError).
  const [localShareError, setShareError] = useState<LocalShareError | null>(
    null,
  );
  const shareError = shownShareError(me, localShareError);
  const [linkCopy, setLinkCopy] = useState<'copied' | 'failed' | null>(null);
  // The page origin for the absolute link, read after mount.
  const [origin, setOrigin] = useState<string | null>(null);
  const [sharing, startSharing] = useTransition();
  const statusHeading = useRef<HTMLHeadingElement>(null);
  const messages = useRef<HTMLDivElement>(null);
  // The revoked note, which takes focus when a change disables the switch.
  const shareNote = useRef<HTMLParagraphElement>(null);
  const focusShareNote = useRef(false);

  // After issuing, the page re-renders as issued: focus its status heading.
  useEffect(() => {
    if (justIssued && me?.state === 'issued') statusHeading.current?.focus();
  }, [justIssued, me]);
  useEffect(() => {
    if (error) messages.current?.focus();
  }, [error]);
  useEffect(() => {
    shownMe.current = me;
  }, [me]);
  // Turning off the link of a revoked certificate disables the switch that
  // had focus: focus its note instead of the page body.
  useEffect(() => {
    if (!focusShareNote.current) return;
    focusShareNote.current = false;
    shareNote.current?.focus();
  }, [share]);
  // #176: a lost answer the first fresh /me does not confirm gets one more
  // fresh /me after SHARE_RECHECK_MS. The effect runs again only when the
  // shown error changes (a new change resets it), so there is no loop; the
  // timer is cleared on unmount and when the learner starts another change.
  useEffect(() => {
    if (shareError !== 'unknown_unconfirmed') return;
    const timer = setTimeout(() => router.refresh(), SHARE_RECHECK_MS);
    return () => clearTimeout(timer);
  }, [shareError, router]);
  useEffect(() => {
    setVerifyAddress(certificateVerifyAddress(window.location.origin));
    setOrigin(window.location.origin);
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
  const summary = (
    <Card
      aria-labelledby={`${id}-issued`}
      className="certificate-card certificate-summary"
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
    </Card>
  );
  // The public link card (#128, 36c), only when /me carries `share`.
  const shareOn = share?.enabled === true;
  const applyShare = (
    intent: 'on' | 'off',
    run: () => ReturnType<typeof setShareAction>,
  ) =>
    startSharing(async () => {
      setShareError(null);
      setShareNotice(null);
      setLinkCopy(null);
      // #176: the certificate and link this page showed when the request
      // was sent. An answer applies only while the page still shows that
      // certificate (answerApplies); a lost answer keeps the intent and the
      // shown link, so a fresh /me can tell whether the change landed.
      const sentCode = certificate.verificationCode;
      const sentLink = share?.enabled ? share.shareCode : null;
      const showShareError = (kind: CertificateShareErrorKey) =>
        setShareError({
          me: shownMe.current,
          kind,
          refresh: refreshShareKeys.includes(kind),
          intent,
          shareCode: sentLink,
        });
      // A request whose answer never comes back rejects; show the Banner
      // instead of crashing the page. Round 6: it may still have reached
      // the server, so nothing is applied and a fresh /me shows the result.
      let result: Awaited<ReturnType<typeof setShareAction>>;
      try {
        result = await run();
      } catch (error) {
        unstable_rethrow(error);
        // #176: another account or certificate shows now: apply nothing.
        if (!answerApplies(sentCode, shownMe.current)) return;
        showShareError('unknown');
        router.refresh();
        return;
      }
      // #176: an answer for a certificate the page no longer shows (an
      // in-place refresh brought another account's /me) applies nothing.
      if (!answerApplies(sentCode, shownMe.current)) return;
      if (result.share) {
        focusShareNote.current = shareSwitchDisabled(active, result.share);
        setLocalShare({ me: shownMe.current, share: result.share });
        setShareNotice(result.share.enabled ? 'on' : 'off');
        return;
      }
      // The switch keeps its last confirmed state.
      const kind = shareErrorKeyOf(result.error ?? 'error');
      showShareError(kind);
      // A stale page (another account signed in, or the link changed
      // elsewhere) or a lost answer ('unknown') applies nothing and reloads
      // /me from the server.
      if (refreshShareKeys.includes(kind)) router.refresh();
    });
  // Round 5: every change names the certificate this page shows, and
  // turning off names the link it shows, so the API refuses a stale page.
  const shownCode = certificate.verificationCode;
  const turnOn = () => applyShare('on', () => setShareAction(true, shownCode));
  const turnOff = () => {
    setConfirmOff(false);
    const shownLink = share?.enabled ? share.shareCode : null;
    applyShare('off', () => setShareAction(false, shownCode, shownLink));
  };
  const copyLink = async () => {
    if (!share?.enabled) return;
    try {
      await navigator.clipboard.writeText(
        certificateShareAddress(origin, share.shareCode),
      );
      setLinkCopy('copied');
    } catch {
      setLinkCopy('failed');
    }
  };
  const shareCard = share && (
    <Card
      aria-labelledby={`${id}-share`}
      className="certificate-card certificate-share"
    >
      <h3 id={`${id}-share`} className="certificate-share-title">
        {t.shareTitle}
      </h3>
      {shareError && (
        <Banner
          tone={staleShareKeys.includes(shareError) ? 'warning' : 'danger'}
        >
          {t.shareErrors[shareError]}
        </Banner>
      )}
      <Switch
        checked={shareOn}
        onChange={(next) => (next ? turnOn() : setConfirmOff(true))}
        label={t.shareLabel}
        description={t.shareDescription}
        busy={sharing}
        disabled={shareSwitchDisabled(active, share)}
      />
      {shareSwitchDisabled(active, share) && (
        <p className="hint" ref={shareNote} tabIndex={-1}>
          {t.shareRevoked}
        </p>
      )}
      <p className="hint" aria-live="polite">
        {shareNotice === 'on'
          ? t.shareNowOn
          : shareNotice === 'off'
            ? t.shareNowOff
            : ''}
      </p>
      {share.enabled && (
        <div className="certificate-share-link">
          <span className="certificate-row-label">{t.shareLinkLabel}</span>
          <span className="certificate-share-address">
            <bdi dir="ltr" className="mono">
              {certificateShareAddress(origin, share.shareCode)}
            </bdi>
          </span>
          <span className="certificate-share-actions">
            <Button
              variant="text"
              aria-label={t.copyLinkLabel}
              onClick={copyLink}
            >
              {t.copyLink}
            </Button>
            <a
              href={`/certificates/share/${share.shareCode}`}
              className="certificate-action"
            >
              {t.openLink}
            </a>
          </span>
          <p className="hint" aria-live="polite">
            {linkCopy === 'copied'
              ? t.linkCopied
              : linkCopy === 'failed'
                ? t.copyFailed
                : ''}
          </p>
          <p className="hint">{t.shareOnHint}</p>
          <p className="hint">{withDate(t.sharedOn, date(share.sharedAt))}</p>
        </div>
      )}
      <ModalDialog
        open={confirmOff}
        onClose={() => setConfirmOff(false)}
        title={t.offConfirmTitle}
        closeLabel={t.close}
        className="certificate-modal"
        describedBy={`${id}-off-body`}
      >
        {confirmOff && (
          <>
            <p id={`${id}-off-body`}>{t.offConfirmBody}</p>
            <div className="certificate-dialog-actions">
              <Button
                variant="text"
                onClick={() => setConfirmOff(false)}
                data-autofocus
              >
                {t.back}
              </Button>
              <Button onClick={turnOff}>{t.offConfirm}</Button>
            </div>
          </>
        )}
      </ModalDialog>
    </Card>
  );
  if (!active)
    return shareCard ? (
      <div className="certificate-revoked-stack">
        {summary}
        {shareCard}
      </div>
    ) : (
      summary
    );
  return (
    <div className="certificate-layout">
      <CertificateDocument
        locale={locale}
        certificate={certificate}
        verifyAddress={verifyAddress}
      />
      <div className="certificate-side">
        {summary}
        <Card
          aria-labelledby={`${id}-download`}
          className="certificate-card certificate-download"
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
        </Card>
        {shareCard}
      </div>
    </div>
  );
}
