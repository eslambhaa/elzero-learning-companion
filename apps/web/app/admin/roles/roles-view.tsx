'use client';

import {
  adminReasonMaxLength,
  adminReasonSchema,
  grantableRoles,
  roleChangeBodySchema,
  type GrantableRole,
  type RoleChangeBody,
  type RoleHolder,
} from '@elzero/shared';
import { AppIcon, Button, Card, ModalDialog } from '@elzero/ui';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import type { AdminRoleError } from '../../api-client';
import type { Locale } from '../../preferences';
import { adminRolesCopy } from '../roles-copy';

export type RoleChangeResult =
  | { ok: true; outcome: 'changed' | 'unchanged' }
  | { ok: false; error: AdminRoleError };
export type RolesActions = {
  changeRole: (change: RoleChangeBody) => Promise<RoleChangeResult>;
};

type Pending = {
  userId: string;
  role: GrantableRole;
  enabled: boolean;
  reason: string;
  // A Revoke from the table asks for its reason in the dialog.
  fromRow: boolean;
};
type FieldErrors = { userId?: boolean; role?: boolean; reason?: boolean };
type Message = { tone: 'success' | 'error'; text: string } | null;
type Copy = (typeof adminRolesCopy)[Locale];

const isGrantable = (role: string): role is GrantableRole =>
  (grantableRoles as readonly string[]).includes(role);
// Counted as the schema counts: code points after NFC and trimming.
const reasonLength = (value: string) =>
  [...value.normalize('NFC').trim()].length;
// maxLength counts UTF-16 units, so it allows two per code point and the
// counter and the schema decide.
const reasonMaxLength = 2 * adminReasonMaxLength;
// Errors worth a second try: the dialog stays open and keeps the reason.
const retryable = (error: AdminRoleError) =>
  error === 'rate_limited' || error === 'unavailable';
// Errors about the User ID field of the form.
const userErrors: AdminRoleError[] = ['user_not_found', 'self_change'];
// A reason is one line: Enter adds no line break.
const oneLine = (event: KeyboardEvent<HTMLTextAreaElement>) => {
  if (event.key === 'Enter' && !event.nativeEvent.isComposing)
    event.preventDefault();
};

// The characters left, as the schema counts them, with a polite
// announcement near the limit.
function ReasonCounter({
  id,
  value,
  locale,
}: {
  id: string;
  value: string;
  locale: Locale;
}) {
  const p = adminRolesCopy[locale].rolesPage;
  const count = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en');
  const left = adminReasonMaxLength - reasonLength(value);
  const text =
    left >= 0
      ? `${p.charactersLeft} ${count.format(left)}`
      : `${p.charactersOver} ${count.format(-left)}`;
  return (
    <>
      <p className="hint" id={id}>
        {text}
      </p>
      <p className="visually-hidden" aria-live="polite">
        {left <= 50 ? text : ''}
      </p>
    </>
  );
}

function Unavailable({ t }: { t: Copy }) {
  return (
    <p className="alert" role="alert">
      {t.errors.unavailable} <a href="">{t.reload}</a>
    </p>
  );
}

// /admin/roles (#37, 37a): the holders table, the change form and a modal
// confirmation. The checks here mirror the shared contracts only to help the
// admin; the API and the database decide every rule again.
export function RolesView({
  locale,
  holders,
  actions,
}: {
  locale: Locale;
  holders: RoleHolder[] | null;
  actions: RolesActions;
}) {
  const t = adminRolesCopy[locale];
  const p = t.rolesPage;
  const id = useId();
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState<GrantableRole | ''>('');
  const [enabled, setEnabled] = useState(true);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [rowReason, setRowReason] = useState('');
  const [rowReasonInvalid, setRowReasonInvalid] = useState(false);
  const [userError, setUserError] = useState<AdminRoleError | null>(null);
  const [dialogError, setDialogError] = useState<AdminRoleError | null>(null);
  const [message, setMessage] = useState<Message>(null);
  // Bumped on every outcome; focus follows once the dialog has closed.
  const [outcomes, setOutcomes] = useState(0);
  const [dialogErrors, setDialogErrors] = useState(0);
  const [busy, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const dialogErrorRef = useRef<HTMLParagraphElement>(null);
  const rowReasonRef = useRef<HTMLTextAreaElement>(null);
  const focusResult = useRef(false);

  // After Confirm the opener may be gone (a revoked row) or disabled (the
  // form's button while saving), so focus goes to the result itself, which
  // is then read. This runs after the dialog returned focus to its opener;
  // Back and Esc leave focus with the opener.
  useEffect(() => {
    if (pending !== null || !focusResult.current) return;
    focusResult.current = false;
    resultRef.current?.focus();
  }, [outcomes, pending]);
  useEffect(() => {
    if (dialogErrors > 0) dialogErrorRef.current?.focus();
  }, [dialogErrors]);

  const dates = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'long',
    timeZone: 'UTC',
  });

  if (!holders) return <Unavailable t={t} />;

  const describedBy = (...ids: (string | false | undefined)[]) =>
    ids.filter(Boolean).join(' ');

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    const parsed = roleChangeBodySchema.safeParse({
      userId: userId.trim(),
      role,
      enabled,
      reason,
    });
    setUserError(null);
    if (!parsed.success) {
      const paths = new Set(parsed.error.issues.map((i) => String(i.path[0])));
      setErrors({
        userId: paths.has('userId'),
        role: paths.has('role'),
        reason: paths.has('reason'),
      });
      // Move focus to the first field to fix; its error is read with it.
      requestAnimationFrame(() =>
        formRef.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]')
          ?.focus(),
      );
      return;
    }
    setErrors({});
    setDialogError(null);
    setPending({ ...parsed.data, fromRow: false });
  }

  function revokeFromRow(holder: RoleHolder) {
    if (!isGrantable(holder.role)) return;
    setMessage(null);
    setRowReason('');
    setRowReasonInvalid(false);
    setDialogError(null);
    setPending({
      userId: holder.userId,
      role: holder.role,
      enabled: false,
      reason: '',
      fromRow: true,
    });
  }

  function confirm() {
    if (!pending) return;
    const change = roleChangeBodySchema.safeParse({
      userId: pending.userId,
      role: pending.role,
      enabled: pending.enabled,
      reason: pending.fromRow ? rowReason : pending.reason,
    });
    if (!change.success) {
      const invalid =
        pending.fromRow && !adminReasonSchema.safeParse(rowReason).success;
      setRowReasonInvalid(invalid);
      if (invalid) rowReasonRef.current?.focus();
      return;
    }
    const fromForm = !pending.fromRow;
    setDialogError(null);
    startTransition(async () => {
      const result = await actions.changeRole(change.data);
      if (!result.ok && retryable(result.error)) {
        // Keep the dialog and its reason; the error is read inside it.
        setDialogError(result.error);
        setDialogErrors((n) => n + 1);
        return;
      }
      focusResult.current = true;
      setPending(null);
      setOutcomes((n) => n + 1);
      if (!result.ok) {
        setMessage({ tone: 'error', text: t.errors[result.error] });
        if (fromForm && userErrors.includes(result.error)) {
          setUserError(result.error);
          setErrors({ userId: true });
        }
        return;
      }
      setMessage({
        tone: 'success',
        text:
          result.outcome === 'unchanged'
            ? t.results.unchanged
            : change.data.enabled
              ? t.results.granted
              : t.results.revoked,
      });
      if (fromForm && result.outcome === 'changed') setReason('');
    });
  }

  const reasonErrorId = `${id}-reason-error`;
  const rowReasonErrorId = `${id}-row-reason-error`;
  const closeDialog = () => {
    if (busy) return;
    setPending(null);
    setDialogError(null);
  };

  return (
    <>
      <Card
        className="admin-card admin-holders-card"
        aria-labelledby={`${id}-holders`}
      >
        <div className="admin-card-head">
          <AppIcon name="user" />
          <h2 id={`${id}-holders`}>{p.holdersTitle}</h2>
        </div>
        {holders.length === 0 ? (
          <p>{p.noHolders}</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <caption className="visually-hidden">{p.holdersTitle}</caption>
              <thead>
                <tr>
                  <th scope="col">{p.userColumn}</th>
                  <th scope="col">{p.roleColumn}</th>
                  <th scope="col">{p.grantedColumn}</th>
                  <th scope="col">{p.actionColumn}</th>
                </tr>
              </thead>
              <tbody>
                {holders.map((holder) => (
                  <tr key={`${holder.role}/${holder.userId}`}>
                    <td data-label={p.userColumn}>
                      <bdi dir="ltr" className="mono">
                        {holder.userId}
                      </bdi>
                    </td>
                    <td data-label={p.roleColumn}>{t.roles[holder.role]}</td>
                    <td data-label={p.grantedColumn}>
                      {holder.grantedAt ? (
                        <time
                          dateTime={holder.grantedAt}
                          suppressHydrationWarning
                        >
                          {dates.format(new Date(holder.grantedAt))}
                        </time>
                      ) : (
                        <span className="hint">{p.notRecorded}</span>
                      )}
                    </td>
                    <td data-label={p.actionColumn}>
                      {isGrantable(holder.role) ? (
                        <Button
                          variant="outlined"
                          onClick={() => revokeFromRow(holder)}
                          disabled={busy}
                        >
                          {p.revoke}
                          <span className="visually-hidden">
                            {' '}
                            {t.roles[holder.role]}, {holder.userId}
                          </span>
                        </Button>
                      ) : (
                        <span className="hint">{p.ownerManaged}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        className="admin-card admin-role-card"
        aria-labelledby={`${id}-change`}
      >
        <div className="admin-card-head">
          <AppIcon name="lock" />
          <h2 id={`${id}-change`}>{p.changeTitle}</h2>
        </div>
        <form
          ref={formRef}
          className="admin-form admin-role-form"
          onSubmit={review}
          noValidate
        >
          <div className="field">
            <label htmlFor={`${id}-user`}>{p.userLabel}</label>
            <input
              id={`${id}-user`}
              name="userId"
              dir="ltr"
              className="mono"
              value={userId}
              onChange={(event) => setUserId(event.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={36}
              required
              aria-invalid={errors.userId || undefined}
              aria-describedby={describedBy(
                `${id}-user-hint`,
                errors.userId && `${id}-user-error`,
              )}
            />
            <p className="hint" id={`${id}-user-hint`}>
              {p.userHint}
            </p>
            {errors.userId && (
              <p className="admin-field-error" id={`${id}-user-error`}>
                {userError ? t.errors[userError] : p.userInvalid}
              </p>
            )}
          </div>
          <div className="field">
            <label htmlFor={`${id}-role`}>{p.roleLabel}</label>
            <select
              id={`${id}-role`}
              name="role"
              value={role}
              onChange={(event) =>
                setRole(
                  isGrantable(event.target.value) ? event.target.value : '',
                )
              }
              required
              aria-invalid={errors.role || undefined}
              aria-describedby={errors.role ? `${id}-role-error` : undefined}
            >
              <option value="">{p.rolePlaceholder}</option>
              {grantableRoles.map((value) => (
                <option key={value} value={value}>
                  {t.roles[value]}
                </option>
              ))}
            </select>
            {errors.role && (
              <p className="admin-field-error" id={`${id}-role-error`}>
                {p.roleInvalid}
              </p>
            )}
          </div>
          <fieldset className="admin-choice">
            <legend>{p.changeLegend}</legend>
            <label>
              <input
                type="radio"
                name="enabled"
                value="grant"
                checked={enabled}
                onChange={() => setEnabled(true)}
              />{' '}
              {p.grant}
            </label>
            <label>
              <input
                type="radio"
                name="enabled"
                value="revoke"
                checked={!enabled}
                onChange={() => setEnabled(false)}
              />{' '}
              {p.revoke}
            </label>
          </fieldset>
          <div className="field">
            <label htmlFor={`${id}-reason`}>{p.reasonLabel}</label>
            <textarea
              id={`${id}-reason`}
              name="reason"
              dir="auto"
              rows={3}
              maxLength={reasonMaxLength}
              required
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              onKeyDown={oneLine}
              aria-invalid={errors.reason || undefined}
              aria-describedby={describedBy(
                `${id}-reason-hint`,
                `${id}-reason-count`,
                errors.reason && reasonErrorId,
              )}
            />
            <p className="hint" id={`${id}-reason-hint`}>
              {p.reasonHint} {p.reasonOneLine}
            </p>
            <ReasonCounter
              id={`${id}-reason-count`}
              value={reason}
              locale={locale}
            />
            {errors.reason && (
              <p className="admin-field-error" id={reasonErrorId}>
                {p.reasonInvalid}
              </p>
            )}
          </div>
          <Button type="submit" disabled={busy}>
            {p.review}
          </Button>
        </form>
        {/* Always rendered, so the region is in the accessibility tree
            before its text arrives and every result is announced. */}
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

      <ModalDialog
        open={pending !== null}
        onClose={closeDialog}
        title={p.confirmTitle}
        closeLabel={p.back}
        describedBy={`${id}-summary-intro`}
        className="admin-modal"
      >
        {pending && (
          <>
            <p id={`${id}-summary-intro`}>{p.confirmIntro}</p>
            <dl className="admin-facts">
              <div>
                <dt>{p.summaryUser}</dt>
                <dd>
                  <bdi dir="ltr" className="mono">
                    {pending.userId}
                  </bdi>
                </dd>
              </div>
              <div>
                <dt>{p.summaryRole}</dt>
                <dd>{t.roles[pending.role]}</dd>
              </div>
              <div>
                <dt>{p.summaryAction}</dt>
                <dd>{pending.enabled ? p.grant : p.revoke}</dd>
              </div>
              {!pending.fromRow && (
                <div>
                  <dt>{p.summaryReason}</dt>
                  <dd>
                    <bdi dir="auto">{pending.reason}</bdi>
                  </dd>
                </div>
              )}
            </dl>
            {pending.fromRow && (
              <div className="field admin-form">
                <label htmlFor={`${id}-row-reason`}>{p.reasonLabel}</label>
                <textarea
                  ref={rowReasonRef}
                  id={`${id}-row-reason`}
                  dir="auto"
                  rows={3}
                  maxLength={reasonMaxLength}
                  required
                  value={rowReason}
                  onChange={(event) => setRowReason(event.target.value)}
                  onKeyDown={oneLine}
                  aria-invalid={rowReasonInvalid || undefined}
                  aria-describedby={describedBy(
                    `${id}-row-reason-hint`,
                    `${id}-row-reason-count`,
                    rowReasonInvalid && rowReasonErrorId,
                  )}
                  data-autofocus
                />
                <p className="hint" id={`${id}-row-reason-hint`}>
                  {p.reasonHint} {p.reasonOneLine}
                </p>
                <ReasonCounter
                  id={`${id}-row-reason-count`}
                  value={rowReason}
                  locale={locale}
                />
                {rowReasonInvalid && (
                  <p
                    className="admin-field-error"
                    id={rowReasonErrorId}
                    role="alert"
                  >
                    {p.reasonInvalid}
                  </p>
                )}
              </div>
            )}
            {dialogError && (
              <p
                ref={dialogErrorRef}
                className="alert admin-dialog-error"
                role="alert"
                tabIndex={-1}
              >
                {t.errors[dialogError]}
              </p>
            )}
            <div className="admin-dialog-actions">
              <Button
                variant="text"
                onClick={closeDialog}
                disabled={busy}
                data-autofocus={pending.fromRow ? undefined : true}
              >
                {p.back}
              </Button>
              <Button
                onClick={confirm}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {busy ? p.pending : p.confirm}
              </Button>
            </div>
          </>
        )}
      </ModalDialog>
    </>
  );
}
