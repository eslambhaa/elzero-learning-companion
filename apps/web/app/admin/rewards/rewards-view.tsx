'use client';

import {
  adminXpQuerySchema,
  xpReversalBodySchema,
  type AdminXpResponse,
  type AdminXpRow,
  type RewardsConfigView,
  type XpReversalBody,
  type XpReversalResponse,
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

export type RewardsActions = {
  lookup: (userId: string) => Promise<AdminActionResult<AdminXpResponse>>;
  reverse: (
    body: XpReversalBody,
  ) => Promise<AdminActionResult<XpReversalResponse>>;
};
type Copy = (typeof adminActionsCopy)[Locale];
type Message = { tone: 'success' | 'error'; text: string } | null;
// Where focus goes once a lookup's result is on the page.
type LookupFocus = 'ledger' | 'status' | 'field';

// Errors worth a second try: the dialog stays open and keeps the reason.
const retryable = (error: AdminActionError) =>
  error === 'rate_limited' || error === 'unavailable';
// After these the ledger no longer matches what the admin saw.
const reloadAfter: (AdminActionError | 'ok')[] = [
  'ok',
  'ledger_entry_not_found',
  'not_reversible',
];
const errorText = (r: Copy['rewards'], error: AdminActionError) =>
  r.errors[error] ?? r.errors.unavailable;

function formats(locale: Locale) {
  const tag = locale === 'ar' ? 'ar-EG' : 'en';
  return {
    number: new Intl.NumberFormat(tag),
    signed: new Intl.NumberFormat(tag, { signDisplay: 'exceptZero' }),
    date: new Intl.DateTimeFormat(tag, {
      dateStyle: 'long',
      timeZone: 'UTC',
    }),
    time: new Intl.DateTimeFormat(tag, {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: 'UTC',
    }),
  };
}

// The read-only configuration of the running API: XP per verified event,
// the levels and the challenges, with the placeholder and code-only notes.
function ConfigSection({
  locale,
  config,
}: {
  locale: Locale;
  config: RewardsConfigView | null;
}) {
  const t = adminActionsCopy[locale];
  const c = t.rewards.config;
  const id = useId();
  const f = formats(locale);
  return (
    <Card
      className="admin-card admin-config-card"
      aria-labelledby={`${id}-title`}
    >
      <div className="admin-card-head">
        <AppIcon name="settings" />
        <h2 id={`${id}-title`}>{c.title}</h2>
      </div>
      {!config ? (
        <p className="alert" role="alert">
          {c.unavailable} <a href="">{t.reload}</a>
        </p>
      ) : (
        <>
          <p className="admin-note">
            {c.placeholder} {c.codeOnly}
          </p>
          <p>
            {c.version}: {f.number.format(config.version)}
          </p>
          <h3>{c.xpTitle}</h3>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <caption className="visually-hidden">{c.xpTitle}</caption>
              <thead>
                <tr>
                  <th scope="col">{c.eventColumn}</th>
                  <th scope="col">{c.xpColumn}</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    'assignment_pass',
                    'project_accepted',
                    'placement_pass',
                  ] as const
                ).map((kind) => (
                  <tr key={kind}>
                    <td data-label={c.eventColumn}>{t.rewards.events[kind]}</td>
                    <td data-label={c.xpColumn}>
                      {f.number.format(config.xp[kind])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>{c.levelsTitle}</h3>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <caption className="visually-hidden">{c.levelsTitle}</caption>
              <thead>
                <tr>
                  <th scope="col">{c.levelColumn}</th>
                  <th scope="col">{c.neededColumn}</th>
                </tr>
              </thead>
              <tbody>
                {config.levels.map((needed, index) => (
                  <tr key={index}>
                    <td data-label={c.levelColumn}>
                      {f.number.format(index + 1)}
                    </td>
                    <td data-label={c.neededColumn}>
                      {f.number.format(needed)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>{c.challengesTitle}</h3>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <caption className="visually-hidden">{c.challengesTitle}</caption>
              <thead>
                <tr>
                  <th scope="col">{c.nameColumn}</th>
                  <th scope="col">{c.periodColumn}</th>
                  <th scope="col">{c.targetColumn}</th>
                  <th scope="col">{c.xpColumn}</th>
                  <th scope="col">{c.versionColumn}</th>
                  <th scope="col">{c.effectiveColumn}</th>
                </tr>
              </thead>
              <tbody>
                {config.challenges.map((challenge) => (
                  <tr key={`${challenge.key}/${challenge.version}`}>
                    <td data-label={c.nameColumn}>
                      <bdi dir="ltr" className="mono">
                        {challenge.key}
                      </bdi>
                    </td>
                    <td data-label={c.periodColumn}>
                      {c.periods[challenge.kind]}
                    </td>
                    <td data-label={c.targetColumn}>
                      {f.number.format(challenge.target)}
                    </td>
                    <td data-label={c.xpColumn}>
                      {f.number.format(challenge.xp)}
                    </td>
                    <td data-label={c.versionColumn}>
                      {f.number.format(challenge.version)}
                    </td>
                    <td data-label={c.effectiveColumn}>
                      <time dateTime={challenge.effectiveFrom}>
                        {f.date.format(new Date(challenge.effectiveFrom))}
                      </time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

// /admin/rewards (#37, 37c): the rewards configuration (read-only) and a
// learner's XP by user ID, with a modal confirmation to reverse one award.
// The user ID goes to a server action, never into the URL. The checks here
// mirror the shared contracts only to help the admin; the API and the
// database decide every rule again.
export function RewardsView({
  locale,
  config,
  actions,
  initial,
}: {
  locale: Locale;
  config: RewardsConfigView | null;
  actions: RewardsActions;
  initial?: AdminXpResponse;
}) {
  const t = adminActionsCopy[locale];
  const r = t.rewards;
  const l = r.lookup;
  const d = r.dialog;
  const form = t.form;
  const id = useId();
  const f = formats(locale);
  const [userId, setUserId] = useState('');
  const [userError, setUserError] = useState<string | null>(null);
  const [ledger, setLedger] = useState<AdminXpResponse | null>(initial ?? null);
  const [pending, setPending] = useState<AdminXpRow | null>(null);
  const [reason, setReason] = useState('');
  const [reasonInvalid, setReasonInvalid] = useState(false);
  const [dialogError, setDialogError] = useState<AdminActionError | null>(null);
  // A ledger with no rows says so in the status region.
  const [message, setMessage] = useState<Message>(
    initial && initial.rows.length === 0
      ? { tone: 'success', text: l.empty }
      : null,
  );
  const [outcomes, setOutcomes] = useState(0);
  const [dialogErrors, setDialogErrors] = useState(0);
  const [lookups, setLookups] = useState(0);
  const [busy, startTransition] = useTransition();
  const userRef = useRef<HTMLInputElement>(null);
  const ledgerRef = useRef<HTMLHeadingElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const dialogErrorRef = useRef<HTMLParagraphElement>(null);
  const focusResult = useRef(false);
  const focusLookup = useRef<LookupFocus | null>(null);
  // The row the reason was written for: reopening the same row after an
  // error keeps the reason.
  const reasonFor = useRef<string | null>(null);

  // After Confirm the Reverse button may be gone, so focus goes to the
  // result, once the dialog has returned focus to its opener.
  useEffect(() => {
    if (pending !== null || !focusResult.current) return;
    focusResult.current = false;
    resultRef.current?.focus();
  }, [outcomes, pending]);
  useEffect(() => {
    if (dialogErrors > 0) dialogErrorRef.current?.focus();
  }, [dialogErrors]);
  // Show XP was disabled while it had focus, so every lookup moves focus
  // once its result is rendered: to the ledger's heading, to the status
  // region (no XP yet, or an error), or back to the field with its error.
  // The status region also announces the result.
  useEffect(() => {
    const target = focusLookup.current;
    if (!target) return;
    focusLookup.current = null;
    const element =
      target === 'ledger'
        ? ledgerRef.current
        : target === 'field'
          ? userRef.current
          : resultRef.current;
    element?.focus();
  }, [lookups]);
  const settleLookup = (target: LookupFocus) => {
    focusLookup.current = target;
    setLookups((n) => n + 1);
  };

  function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    const query = adminXpQuerySchema.safeParse({ userId: userId.trim() });
    if (!query.success) {
      setUserError(form.userInvalid);
      settleLookup('field');
      return;
    }
    setUserError(null);
    startTransition(async () => {
      const result = await actions.lookup(query.data.userId);
      if (result.ok) {
        setLedger(result.data);
        if (result.data.rows.length === 0) {
          setMessage({ tone: 'success', text: l.empty });
          settleLookup('status');
        } else {
          setMessage({ tone: 'success', text: l.found });
          settleLookup('ledger');
        }
        return;
      }
      setLedger(null);
      if (result.error === 'user_not_found') {
        setUserError(errorText(r, result.error));
        settleLookup('field');
        return;
      }
      if (result.error === 'invalid_request') {
        // A lookup has no reason, so the reason-aware message does not fit.
        setUserError(form.userInvalid);
        settleLookup('field');
        return;
      }
      setMessage({ tone: 'error', text: errorText(r, result.error) });
      settleLookup('status');
    });
  }

  function openReverse(row: AdminXpRow) {
    setMessage(null);
    if (reasonFor.current !== row.id) {
      reasonFor.current = row.id;
      setReason('');
    }
    setReasonInvalid(false);
    setDialogError(null);
    setPending(row);
  }

  function confirm() {
    if (!pending || !ledger) return;
    const body = xpReversalBodySchema.safeParse({
      userId: ledger.userId,
      ledgerId: pending.id,
      reason,
    });
    if (!body.success) {
      setReasonInvalid(true);
      reasonRef.current?.focus();
      return;
    }
    setReasonInvalid(false);
    setDialogError(null);
    const learner = ledger.userId;
    startTransition(async () => {
      const result = await actions.reverse(body.data);
      if (!result.ok && retryable(result.error)) {
        setDialogError(result.error);
        setDialogErrors((n) => n + 1);
        return;
      }
      focusResult.current = true;
      setPending(null);
      setOutcomes((n) => n + 1);
      if (!result.ok) {
        setMessage({ tone: 'error', text: errorText(r, result.error) });
      } else {
        // The reconcile may take challenge awards back on a repeat too
        // (the repair path), so the count is told for both outcomes.
        const n = result.data.challengesTakenBack;
        const takenBack =
          n === 0
            ? ''
            : n === 1
              ? ` ${r.results.takenBackOne}`
              : ` ${fill(r.results.takenBack, { count: f.number.format(n) })}`;
        const done =
          result.data.outcome === 'unchanged'
            ? r.results.unchanged
            : r.results.reversed;
        setMessage({ tone: 'success', text: `${done}${takenBack}` });
        if (result.data.outcome !== 'unchanged') reasonFor.current = null;
      }
      if (reloadAfter.includes(result.ok ? 'ok' : result.error)) {
        const fresh = await actions.lookup(learner);
        if (fresh.ok) setLedger(fresh.data);
      }
    });
  }

  const closeDialog = () => {
    if (busy) return;
    setPending(null);
    setDialogError(null);
  };

  const status = (row: AdminXpRow) => {
    if (row.entryKind === 'reversal') return l.reversal;
    if (row.reversedAt)
      return fill(l.reversedOn, {
        date: f.date.format(new Date(row.reversedAt)),
      });
    if (row.eventKind === 'challenge_verified') return l.challengeAward;
    return l.active;
  };

  const userDescribedBy = [`${id}-user-hint`, userError && `${id}-user-error`]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <ConfigSection locale={locale} config={config} />

      <Card
        className="admin-card admin-xp-card"
        aria-labelledby={`${id}-lookup`}
      >
        <div className="admin-card-head">
          <AppIcon name="progress" />
          <h2 id={`${id}-lookup`}>{l.title}</h2>
        </div>
        <form
          className="admin-form admin-role-form"
          onSubmit={lookup}
          noValidate
        >
          <div className="field">
            <label htmlFor={`${id}-user`}>{form.userLabel}</label>
            <input
              ref={userRef}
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
              aria-invalid={userError ? true : undefined}
              aria-describedby={userDescribedBy}
            />
            <p className="hint" id={`${id}-user-hint`}>
              {form.userHint}
            </p>
            {userError && (
              <p className="admin-field-error" id={`${id}-user-error`}>
                {userError}
              </p>
            )}
          </div>
          <Button type="submit" disabled={busy} aria-busy={busy || undefined}>
            {busy && !pending ? form.searching : l.submit}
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

        {ledger && (
          <div className="admin-ledger">
            <h3 id={`${id}-ledger`} ref={ledgerRef} tabIndex={-1}>
              {l.ledgerTitle}
            </h3>
            <dl className="admin-facts admin-review-facts">
              <div>
                <dt>{l.learner}</dt>
                <dd>
                  <bdi dir="ltr" className="mono">
                    {ledger.userId}
                  </bdi>
                </dd>
              </div>
              <div>
                <dt>{l.balance}</dt>
                <dd>
                  {f.number.format(ledger.balance)} {t.xpUnit}
                </dd>
              </div>
              <div>
                <dt>{l.level}</dt>
                <dd>{f.number.format(ledger.level)}</dd>
              </div>
              <div>
                <dt>{l.nextLevel}</dt>
                <dd>
                  {ledger.nextLevelAt === null
                    ? l.topLevel
                    : `${f.number.format(ledger.nextLevelAt)} ${t.xpUnit}`}
                </dd>
              </div>
            </dl>
            {ledger.rows.length > 0 && (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <caption className="visually-hidden">{l.caption}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{l.timeColumn}</th>
                      <th scope="col">{l.eventColumn}</th>
                      <th scope="col">{l.sourceColumn}</th>
                      <th scope="col">{l.versionColumn}</th>
                      <th scope="col">{l.xpColumn}</th>
                      <th scope="col">{l.statusColumn}</th>
                      <th scope="col">{l.actionColumn}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.rows.map((row) => (
                      <tr key={row.id}>
                        <td
                          data-label={l.timeColumn}
                          id={`${id}-${row.id}-time`}
                        >
                          <time dateTime={row.createdAt}>
                            {f.time.format(new Date(row.createdAt))}
                          </time>
                        </td>
                        <td
                          data-label={l.eventColumn}
                          id={`${id}-${row.id}-event`}
                        >
                          {r.events[row.eventKind]}
                        </td>
                        <td data-label={l.sourceColumn}>
                          <bdi dir="ltr" className="mono">
                            {row.sourceId}
                          </bdi>
                        </td>
                        <td data-label={l.versionColumn}>
                          {f.number.format(row.awardVersion)}
                        </td>
                        <td data-label={l.xpColumn}>
                          <bdi dir="ltr">{f.signed.format(row.xp)}</bdi>
                        </td>
                        <td data-label={l.statusColumn}>{status(row)}</td>
                        <td data-label={l.actionColumn}>
                          {row.reversible ? (
                            <Button
                              variant="outlined"
                              onClick={() => openReverse(row)}
                              disabled={busy}
                              aria-describedby={`${id}-${row.id}-event ${id}-${row.id}-time`}
                            >
                              {l.reverse}
                            </Button>
                          ) : (
                            <>
                              <span aria-hidden="true">–</span>
                              <span className="visually-hidden">{l.none}</span>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {ledger.more && <p className="hint">{l.more}</p>}
          </div>
        )}
      </Card>

      <ModalDialog
        open={pending !== null}
        onClose={closeDialog}
        title={d.title}
        closeLabel={form.back}
        describedBy={`${id}-intro ${id}-consequence`}
        className="admin-modal"
      >
        {pending && ledger && (
          <>
            <p id={`${id}-intro`}>{d.intro}</p>
            <dl className="admin-facts">
              <div>
                <dt>{d.learner}</dt>
                <dd>
                  <bdi dir="ltr" className="mono">
                    {ledger.userId}
                  </bdi>
                </dd>
              </div>
              <div>
                <dt>{d.event}</dt>
                <dd>{r.events[pending.eventKind]}</dd>
              </div>
              <div>
                <dt>{d.source}</dt>
                <dd>
                  <bdi dir="ltr" className="mono">
                    {pending.sourceId}
                  </bdi>
                </dd>
              </div>
              <div>
                <dt>{d.amount}</dt>
                <dd>
                  <bdi dir="ltr">{f.signed.format(-pending.xp)}</bdi> {t.xpUnit}
                </dd>
              </div>
            </dl>
            <p id={`${id}-consequence`} className="admin-note">
              {d.consequence} {d.final}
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
                {errorText(r, dialogError)}
              </p>
            )}
            <div className="admin-dialog-actions">
              <Button variant="text" onClick={closeDialog} disabled={busy}>
                {form.back}
              </Button>
              <Button
                onClick={confirm}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {busy ? form.pending : form.confirm}
              </Button>
            </div>
          </>
        )}
      </ModalDialog>
    </>
  );
}
