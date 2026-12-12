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
import { Button, ModalDialog } from '@elzero/ui';
import { useId, useRef, useState, useTransition, type FormEvent } from 'react';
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

const isGrantable = (role: string): role is GrantableRole =>
  (grantableRoles as readonly string[]).includes(role);
const codePoints = (value: string) => [...value].length;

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
  const [message, setMessage] = useState<Message>(null);
  const [busy, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  const dates = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
  const count = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en');
  const left = adminReasonMaxLength - codePoints(reason);

  if (!holders)
    return (
      <p className="alert" role="alert">
        {t.errors.unavailable}
      </p>
    );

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
    setPending({ ...parsed.data, fromRow: false });
  }

  function revokeFromRow(holder: RoleHolder) {
    if (!isGrantable(holder.role)) return;
    setMessage(null);
    setRowReason('');
    setRowReasonInvalid(false);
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
      setRowReasonInvalid(
        pending.fromRow && !adminReasonSchema.safeParse(rowReason).success,
      );
      return;
    }
    const fromForm = !pending.fromRow;
    startTransition(async () => {
      const result = await actions.changeRole(change.data);
      setPending(null);
      if (!result.ok) {
        setMessage({ tone: 'error', text: t.errors[result.error] });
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

  return (
    <>
      <section className="admin-card" aria-labelledby={`${id}-holders`}>
        <h2 id={`${id}-holders`}>{p.holdersTitle}</h2>
        {holders.length === 0 ? (
          <p>{p.noHolders}</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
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
      </section>

      <section className="admin-card" aria-labelledby={`${id}-change`}>
        <h2 id={`${id}-change`}>{p.changeTitle}</h2>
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
                {p.userInvalid}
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
              maxLength={adminReasonMaxLength}
              required
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              aria-invalid={errors.reason || undefined}
              aria-describedby={describedBy(
                `${id}-reason-hint`,
                `${id}-reason-count`,
                errors.reason && reasonErrorId,
              )}
            />
            <p className="hint" id={`${id}-reason-hint`}>
              {p.reasonHint}
            </p>
            <p className="hint" id={`${id}-reason-count`}>
              {p.charactersLeft} {count.format(Math.max(0, left))}
            </p>
            <p className="visually-hidden" aria-live="polite">
              {left <= 50 ? `${p.charactersLeft} ${count.format(left)}` : ''}
            </p>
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
        <p
          role="status"
          aria-live="polite"
          className={
            message?.tone === 'error' ? 'admin-result alert' : 'admin-result'
          }
        >
          {message?.text ?? ''}
        </p>
      </section>

      <ModalDialog
        open={pending !== null}
        onClose={() => {
          if (!busy) setPending(null);
        }}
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
                  id={`${id}-row-reason`}
                  dir="auto"
                  rows={3}
                  maxLength={adminReasonMaxLength}
                  required
                  value={rowReason}
                  onChange={(event) => setRowReason(event.target.value)}
                  aria-invalid={rowReasonInvalid || undefined}
                  aria-describedby={describedBy(
                    `${id}-row-reason-hint`,
                    rowReasonInvalid && rowReasonErrorId,
                  )}
                  data-autofocus
                />
                <p className="hint" id={`${id}-row-reason-hint`}>
                  {p.reasonHint}
                </p>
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
            <div className="admin-dialog-actions">
              <Button
                variant="text"
                onClick={() => setPending(null)}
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
