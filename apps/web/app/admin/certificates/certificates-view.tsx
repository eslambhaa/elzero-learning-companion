'use client';

import {
  adminCertificateQuerySchema,
  certificateRevocationBodySchema,
  formatVerificationCode,
  type AdminCertificate,
  type AdminCertificateResponse,
  type CertificateRevocationBody,
  type CertificateRevocationResponse,
} from '@elzero/shared';
import { AppIcon, Button, Card, ModalDialog } from '@elzero/ui';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from 'react';
import type { AdminActionError, AdminActionResult } from '../../api-client';
import type { Locale } from '../../preferences';
import { adminActionsCopy, fill } from '../actions-copy';
import { ReasonField } from '../reason-field';

export type CertificateLookup = { userId: string } | { code: string };
export type CertificatesActions = {
  find: (
    lookup: CertificateLookup,
  ) => Promise<AdminActionResult<AdminCertificateResponse>>;
  revoke: (
    body: CertificateRevocationBody,
  ) => Promise<AdminActionResult<CertificateRevocationResponse>>;
};
type Copy = (typeof adminActionsCopy)[Locale];
type Message = { tone: 'success' | 'error'; text: string } | null;
type Mode = 'userId' | 'code';
// Where focus goes once a lookup's result is on the page.
type LookupFocus = 'card' | 'status' | 'field';

const retryable = (error: AdminActionError) =>
  error === 'rate_limited' || error === 'unavailable';
const errorText = (c: Copy['certificates'], error: AdminActionError) =>
  c.errors[error] ?? c.errors.unavailable;

// /admin/certificates (#37, 37c): find a certificate by user ID or
// verification code (dashes and case do not matter), then revoke an active
// one with a reason in a modal confirmation. Revocation is final. The
// signed-in admin's own certificate has no Revoke; the API and the database
// refuse it anyway, as every other rule.
export function CertificatesView({
  locale,
  actions,
  adminId,
  initial,
}: {
  locale: Locale;
  actions: CertificatesActions;
  adminId: string;
  // A found certificate, null for a lookup that found nothing, or
  // undefined before any lookup.
  initial?: AdminCertificate | null;
}) {
  const t = adminActionsCopy[locale];
  const c = t.certificates;
  const k = c.card;
  const form = t.form;
  const id = useId();
  const tag = locale === 'ar' ? 'ar-EG' : 'en';
  const date = new Intl.DateTimeFormat(tag, {
    dateStyle: 'long',
    timeZone: 'UTC',
  });
  const [mode, setMode] = useState<Mode>('userId');
  const [value, setValue] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [found, setFound] = useState<AdminCertificate | null | undefined>(
    initial,
  );
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonInvalid, setReasonInvalid] = useState(false);
  const [dialogError, setDialogError] = useState<AdminActionError | null>(null);
  // A lookup that found nothing says so in the status region.
  const [message, setMessage] = useState<Message>(
    initial === null ? { tone: 'success', text: k.none } : null,
  );
  const [outcomes, setOutcomes] = useState(0);
  const [dialogErrors, setDialogErrors] = useState(0);
  const [lookups, setLookups] = useState(0);
  const [busy, startTransition] = useTransition();
  const fieldRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLHeadingElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const dialogErrorRef = useRef<HTMLParagraphElement>(null);
  const focusResult = useRef(false);
  const focusLookup = useRef<LookupFocus | null>(null);
  // The certificate the reason was written for: reopening it after an
  // error keeps the reason.
  const reasonFor = useRef<string | null>(null);

  useEffect(() => {
    if (confirming || !focusResult.current) return;
    focusResult.current = false;
    resultRef.current?.focus();
  }, [outcomes, confirming]);
  useEffect(() => {
    if (dialogErrors > 0) dialogErrorRef.current?.focus();
  }, [dialogErrors]);
  // Find was disabled while it had focus, so every lookup moves focus once
  // its result is rendered: to the found card's heading, to the status
  // region (nothing found, or an error), or back to the field with its
  // error. The status region also announces the result.
  useEffect(() => {
    const target = focusLookup.current;
    if (!target) return;
    focusLookup.current = null;
    const element =
      target === 'card'
        ? cardRef.current
        : target === 'field'
          ? fieldRef.current
          : resultRef.current;
    element?.focus();
  }, [lookups]);
  const settleLookup = (target: LookupFocus) => {
    focusLookup.current = target;
    setLookups((n) => n + 1);
  };

  function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    // The shared query schema checks the UUID or normalizes the code
    // (normalizeVerificationCode: dashes, spaces and case do not matter).
    const parsed = adminCertificateQuerySchema.safeParse(
      mode === 'userId' ? { userId: value.trim() } : { code: value },
    );
    if (!parsed.success) {
      setFieldError(
        mode === 'userId' ? form.userInvalid : c.lookup.codeInvalid,
      );
      settleLookup('field');
      return;
    }
    const lookup: CertificateLookup = parsed.data;
    setFieldError(null);
    startTransition(async () => {
      const result = await actions.find(lookup);
      if (result.ok) {
        setFound(result.data.certificate);
        setMessage({ tone: 'success', text: k.found });
        settleLookup('card');
        return;
      }
      if (result.error === 'certificate_not_found') {
        setFound(null);
        setMessage({ tone: 'success', text: k.none });
        settleLookup('status');
        return;
      }
      setFound(undefined);
      if (result.error === 'invalid_request') {
        setFieldError(
          mode === 'userId' ? form.userInvalid : c.lookup.codeInvalid,
        );
        settleLookup('field');
        return;
      }
      setMessage({ tone: 'error', text: errorText(c, result.error) });
      settleLookup('status');
    });
  }

  function openRevoke() {
    setMessage(null);
    if (found && reasonFor.current !== found.userId) {
      reasonFor.current = found.userId;
      setReason('');
    }
    setReasonInvalid(false);
    setDialogError(null);
    setConfirming(true);
  }

  function confirm() {
    if (!found) return;
    const body = certificateRevocationBodySchema.safeParse({
      userId: found.userId,
      reason,
    });
    if (!body.success) {
      setReasonInvalid(true);
      reasonRef.current?.focus();
      return;
    }
    setReasonInvalid(false);
    setDialogError(null);
    const certificate = found;
    startTransition(async () => {
      const result = await actions.revoke(body.data);
      if (!result.ok && retryable(result.error)) {
        setDialogError(result.error);
        setDialogErrors((n) => n + 1);
        return;
      }
      focusResult.current = true;
      setConfirming(false);
      setOutcomes((n) => n + 1);
      if (!result.ok) {
        setMessage({ tone: 'error', text: errorText(c, result.error) });
        if (result.error === 'certificate_not_found') setFound(null);
        return;
      }
      reasonFor.current = null;
      setFound({
        ...certificate,
        status: 'revoked',
        revokedAt: result.data.revokedAt,
      });
      setMessage({
        tone: 'success',
        text:
          result.data.outcome === 'unchanged'
            ? c.results.unchanged
            : c.results.revoked,
      });
    });
  }

  const closeDialog = () => {
    if (busy) return;
    setConfirming(false);
    setDialogError(null);
  };

  const own =
    found !== null &&
    found !== undefined &&
    found.userId.toLowerCase() === adminId.toLowerCase();
  const canRevoke = found?.status === 'active' && !own;
  const statusText = (certificate: AdminCertificate) =>
    certificate.status === 'active'
      ? k.valid
      : fill(k.revokedOn, {
          date: certificate.revokedAt
            ? date.format(new Date(certificate.revokedAt))
            : '',
        });
  const facts = (certificate: AdminCertificate) => (
    <>
      <div>
        <dt>{k.name}</dt>
        <dd>
          <bdi dir="auto">{certificate.printedName}</bdi>
        </dd>
      </div>
      <div>
        <dt>{k.code}</dt>
        <dd>
          <bdi dir="ltr" className="mono">
            {formatVerificationCode(certificate.verificationCode)}
          </bdi>
        </dd>
      </div>
      <div>
        <dt>{k.user}</dt>
        <dd>
          <bdi dir="ltr" className="mono">
            {certificate.userId}
          </bdi>
        </dd>
      </div>
    </>
  );
  const fieldDescribedBy = [
    `${id}-field-hint`,
    fieldError && `${id}-field-error`,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <Card
        className="admin-card admin-cert-lookup-card"
        aria-labelledby={`${id}-lookup`}
      >
        <div className="admin-card-head">
          <AppIcon name="search" />
          <h2 id={`${id}-lookup`}>{c.lookup.title}</h2>
        </div>
        <form className="admin-form admin-role-form" onSubmit={find} noValidate>
          <fieldset className="admin-choice">
            <legend>{c.lookup.legend}</legend>
            <label>
              <input
                type="radio"
                name="by"
                value="userId"
                checked={mode === 'userId'}
                onChange={() => {
                  setMode('userId');
                  setFieldError(null);
                }}
              />{' '}
              {c.lookup.byUser}
            </label>
            <label>
              <input
                type="radio"
                name="by"
                value="code"
                checked={mode === 'code'}
                onChange={() => {
                  setMode('code');
                  setFieldError(null);
                }}
              />{' '}
              {c.lookup.byCode}
            </label>
          </fieldset>
          <div className="field">
            <label htmlFor={`${id}-field`}>
              {mode === 'userId' ? form.userLabel : c.lookup.codeLabel}
            </label>
            <input
              ref={fieldRef}
              id={`${id}-field`}
              name={mode}
              dir="ltr"
              className="mono"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={64}
              required
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldDescribedBy}
            />
            <p className="hint" id={`${id}-field-hint`}>
              {mode === 'userId' ? form.userHint : c.lookup.codeHint}
            </p>
            {fieldError && (
              <p className="admin-field-error" id={`${id}-field-error`}>
                {fieldError}
              </p>
            )}
          </div>
          <Button type="submit" disabled={busy} aria-busy={busy || undefined}>
            {busy && !confirming ? form.searching : c.lookup.submit}
          </Button>
        </form>
        {/* Always rendered, so every result is announced. */}
        <p
          ref={resultRef}
          role="status"
          aria-live="polite"
          tabIndex={-1}
          className={
            message?.tone === 'error' ? 'admin-result alert' : 'admin-result'
          }
        >
          {message?.text ?? ''}
        </p>
      </Card>

      {found && (
        <Card
          className="admin-card admin-cert-card"
          aria-labelledby={`${id}-card`}
        >
          <div className="admin-card-head">
            <AppIcon name="info" />
            <h2 id={`${id}-card`} ref={cardRef} tabIndex={-1}>
              {k.title}
            </h2>
          </div>
          <dl className="admin-facts admin-review-facts">
            <div>
              <dt>{k.status}</dt>
              <dd>
                <strong>{statusText(found)}</strong>
              </dd>
            </div>
            {facts(found)}
            <div>
              <dt>{k.issued}</dt>
              <dd>
                <time dateTime={found.issuedAt}>
                  {date.format(new Date(found.issuedAt))}
                </time>
              </dd>
            </div>
            <div>
              <dt>{k.edition}</dt>
              <dd>
                <bdi dir="ltr" className="mono">
                  {found.contentVersionId}
                </bdi>
              </dd>
            </div>
          </dl>
          {canRevoke && (
            <Button variant="outlined" onClick={openRevoke} disabled={busy}>
              {k.revoke}
            </Button>
          )}
          {own && found.status === 'active' && <p className="hint">{k.own}</p>}
        </Card>
      )}

      <ModalDialog
        open={confirming && Boolean(found)}
        onClose={closeDialog}
        title={c.dialog.title}
        closeLabel={form.back}
        describedBy={`${id}-intro ${id}-permanent`}
        className="admin-modal"
      >
        {found && (
          <>
            <p id={`${id}-intro`}>{c.dialog.intro}</p>
            <dl className="admin-facts">{facts(found)}</dl>
            <p id={`${id}-permanent`} className="admin-note">
              {c.dialog.permanent}
            </p>
            <ReasonField
              id={`${id}-reason`}
              locale={locale}
              value={reason}
              onChange={setReason}
              invalid={reasonInvalid}
              inputRef={reasonRef}
            />
            {dialogError && (
              <p
                ref={dialogErrorRef}
                className="alert admin-dialog-error"
                role="alert"
                tabIndex={-1}
              >
                {errorText(c, dialogError)}
              </p>
            )}
            <div className="admin-dialog-actions">
              <Button variant="text" onClick={closeDialog} disabled={busy}>
                {form.back}
              </Button>
              <Button
                className="admin-danger"
                onClick={confirm}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {busy ? form.pending : c.dialog.confirm}
              </Button>
            </div>
          </>
        )}
      </ModalDialog>
    </>
  );
}
