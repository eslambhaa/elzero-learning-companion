'use client';

import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AppIcon, Button, Card } from '@elzero/ui';
import {
  adminReasonSchema,
  type ModerationAction,
  type ModerationHoldsResponse,
  type ModerationQueueResponse,
} from '@elzero/shared';
import type { ModerationError } from '../../api-client';
import type { Locale } from '../../preferences';
import { adminModerationCopy } from '../moderation-copy';
import { ReasonField } from '../reason-field';

// The moderation queue (#124, owner Q4): open reports oldest first, then the
// hidden projects and suspended members with their reversals. Every action
// is manual and needs a reason; the database checks the moderator role and
// every rule again. Only pseudonyms, titles, links, report text and dates
// are shown: no account identity of anyone.
export type ModerationActions = {
  moderate: (
    reportId: unknown,
    action: unknown,
    reason: unknown,
  ) => Promise<ModerationError | null>;
  restore: (
    entryId: unknown,
    reason: unknown,
  ) => Promise<ModerationError | null>;
  lift: (alias: unknown, reason: unknown) => Promise<ModerationError | null>;
};
export type ConfirmKind = ModerationAction | 'restore' | 'lift';
type Step = 'reason' | 'effect';
type Item = ModerationQueueResponse['items'][number];
type Title = { ar: string | null; en: string | null };
// The open confirm: the action, the report, entry or alias it is for (an
// alias never looks like a uuid), and the name its buttons carry.
type Open = { kind: ConfirmKind; target: string; subject: string };

const pageSize = 20;
// Remove and suspend take a second step that states the effect.
const twoSteps = (kind: ConfirmKind): kind is 'remove' | 'suspend' =>
  kind === 'remove' || kind === 'suspend';
// After these the page no longer matches the server, so it reloads.
const stale: ModerationError[] = [
  'moderation_resolved',
  'moderation_not_found',
  'moderation_not_applicable',
];
// The title in the page language, else the other one (marked with its
// language), else a plain word, as the community cards do.
const titleIn = (locale: Locale, title: Title, fallback: string) => {
  const other = locale === 'ar' ? 'en' : 'ar';
  if (title[locale]) return { text: title[locale]!, lang: undefined };
  if (title[other]) return { text: title[other]!, lang: other };
  return { text: fallback, lang: undefined };
};
const queueHref = (offset: number) =>
  offset > 0 ? `/admin/moderation?offset=${offset}` : '/admin/moderation';

// One action's inline confirm: the required reason, then (remove, suspend)
// the effect, then the final button.
export function ModerationConfirm({
  locale,
  kind,
  step,
  reason,
  invalid,
  busy,
  error,
  onReason,
  onCancel,
  onNext,
  onBack,
  onConfirm,
}: {
  locale: Locale;
  kind: ConfirmKind;
  step: Step;
  reason: string;
  invalid: boolean;
  busy: boolean;
  error: ModerationError | null;
  onReason: (value: string) => void;
  onCancel: () => void;
  onNext: () => void;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const t = adminModerationCopy[locale];
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const effectRef = useRef<HTMLParagraphElement>(null);
  const effect = step === 'effect' && twoSteps(kind);
  // Each step takes focus: the reason field, or the effect sentence, which
  // is then read. Focus never rests on the final button when it appears, so
  // a held Enter on Continue cannot confirm.
  useEffect(() => {
    if (effect) effectRef.current?.focus();
    else if (step === 'reason') input.current?.focus();
  }, [step, effect]);
  // Distinct keys: Continue and the final button (and Cancel and Back) are
  // different nodes, never one node with a new label.
  // The final button sits in Continue's slot, and when the row does not move
  // (the page scrolled to its end) the second click of a double click on
  // Continue lands on it. `detail` is the click count, so a click past the
  // first is ignored; the keyboard sends 0 and still confirms.
  const final = (
    <Button
      key="final"
      onClick={(event) => {
        if (event.detail > 1) return;
        onConfirm();
      }}
      aria-describedby={effect ? `${id}-effect` : undefined}
      disabled={busy}
      aria-busy={busy || undefined}
      className={twoSteps(kind) ? 'admin-danger' : undefined}
    >
      {busy ? t.form.pending : t.confirm[kind]}
    </Button>
  );
  return (
    <div className="moderation-confirm">
      {effect ? (
        <p
          className="moderation-effect"
          id={`${id}-effect`}
          ref={effectRef}
          tabIndex={-1}
        >
          <AppIcon name="warn" />
          {t.effects[kind]}
        </p>
      ) : (
        <ReasonField
          id={`${id}-reason`}
          locale={locale}
          value={reason}
          onChange={onReason}
          invalid={invalid}
          inputRef={input}
        />
      )}
      {error && (
        <p className="alert" role="alert">
          {t.errors[error]}
        </p>
      )}
      <div className="moderation-confirm-actions">
        {effect ? (
          <Button key="back" variant="text" onClick={onBack} disabled={busy}>
            {t.form.back}
          </Button>
        ) : (
          <Button
            key="cancel"
            variant="text"
            onClick={onCancel}
            disabled={busy}
          >
            {t.form.cancel}
          </Button>
        )}
        {!effect && twoSteps(kind) ? (
          <Button
            key="next"
            variant="tonal"
            onClick={onNext}
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {t.form.next}
          </Button>
        ) : (
          final
        )}
      </div>
    </div>
  );
}

export function ModerationView({
  locale,
  queue,
  holds,
  offset,
  actions,
}: {
  locale: Locale;
  // GET /v1/admin/moderation/queue and /holds; null when that read failed.
  queue: ModerationQueueResponse | null;
  holds: ModerationHoldsResponse | null;
  offset: number;
  actions: ModerationActions;
}) {
  const t = adminModerationCopy[locale];
  const id = useId();
  const router = useRouter();
  const [busy, start] = useTransition();
  const [open, setOpen] = useState<Open | null>(null);
  const [step, setStep] = useState<Step>('reason');
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<ModerationError | null>(null);
  const [message, setMessage] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const messageRef = useRef<HTMLDivElement>(null);
  // The action button that opened the confirm; Cancel returns focus to it.
  const opener = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);
  const numbers = locale === 'ar' ? 'ar-EG' : 'en';
  const date = new Intl.DateTimeFormat(numbers, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
  const count = new Intl.NumberFormat(numbers);
  const when = (value: string) => (
    <time dateTime={value}>{date.format(new Date(value))}</time>
  );

  const begin = (next: Open) => {
    if (busy) return;
    setMessage(null);
    setOpen(next);
    setStep('reason');
    setReason('');
    setInvalid(false);
    setError(null);
  };
  const cancel = () => {
    if (busy) return;
    setOpen(null);
    // The opener stays mounted beside the confirm, so focus goes back to it
    // rather than to the page.
    opener.current?.focus();
  };
  const checked = () => {
    const parsed = adminReasonSchema.safeParse(reason);
    setInvalid(!parsed.success);
    return parsed.success ? parsed.data : null;
  };
  const next = () => {
    if (checked() !== null) {
      setError(null);
      setStep('effect');
    }
  };
  const confirm = () => {
    if (!open) return;
    const text = checked();
    if (text === null) {
      setStep('reason');
      return;
    }
    const { kind, target } = open;
    setError(null);
    start(async () => {
      const failed =
        kind === 'restore'
          ? await actions.restore(target, text)
          : kind === 'lift'
            ? await actions.lift(target, text)
            : await actions.moderate(target, kind, text);
      if (failed && !stale.includes(failed)) {
        setError(failed);
        if (failed === 'invalid_request') {
          setInvalid(true);
          setStep('reason');
        }
        return;
      }
      setOpen(null);
      setMessage(
        failed
          ? { tone: 'error', text: t.errors[failed] }
          : { tone: 'success', text: t.notices[kind] },
      );
      // 'moderation_resolved' and the other stale answers reload too.
      router.refresh();
    });
  };
  const confirmFor = (target: string) =>
    open?.target === target && (
      <ModerationConfirm
        locale={locale}
        kind={open.kind}
        step={step}
        reason={reason}
        invalid={invalid}
        busy={busy}
        error={error}
        onReason={setReason}
        onCancel={cancel}
        onNext={next}
        onBack={() => setStep('reason')}
        onConfirm={confirm}
      />
    );
  const actionButton = (
    kind: ConfirmKind,
    target: string,
    subject: string,
    variant: 'outlined' | 'tonal' = 'outlined',
  ) => (
    <Button
      key={kind}
      variant={variant}
      disabled={busy}
      aria-expanded={open?.target === target && open.kind === kind}
      aria-label={`${t.actions[kind]}: ${subject}`}
      onClick={(event) => {
        opener.current = event.currentTarget;
        begin({ kind, target, subject });
      }}
    >
      {t.actions[kind]}
    </Button>
  );
  const link = (url: string) => (
    <a
      className="moderation-link"
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow ugc"
    >
      {t.queue.open}
      <span className="ui-visually-hidden"> {t.queue.newTab}</span>
    </a>
  );

  const report = (item: Item) => {
    const entry = item.entry;
    const title = entry ? titleIn(locale, entry.title, t.untitled) : null;
    const subject = title
      ? `${item.reportedAlias}, ${title.text}`
      : item.reportedAlias;
    const buttons = [
      actionButton('dismiss', item.reportId, subject, 'tonal'),
      entry?.state === 'visible' &&
        actionButton('hide', item.reportId, subject),
      entry && actionButton('remove', item.reportId, subject),
      !item.memberSuspended && actionButton('suspend', item.reportId, subject),
    ];
    return (
      <li className="moderation-item" key={item.reportId}>
        <div className="moderation-item-head">
          <h3>{t.reasons[item.reason]}</h3>
          <span className="moderation-kind">
            {item.target === 'member'
              ? t.queue.memberTarget
              : t.queue.entryTarget}
          </span>
        </div>
        <p className="moderation-meta">
          {t.queue.reportedOn} {when(item.createdAt)}
        </p>
        <p className="moderation-alias">
          {t.queue.member} <bdi dir="ltr">@{item.reportedAlias}</bdi>
          {item.currentAlias === null ? (
            <> ({t.queue.noAlias})</>
          ) : (
            item.currentAlias !== item.reportedAlias && (
              <>
                {' '}
                ({t.queue.now} <bdi dir="ltr">@{item.currentAlias}</bdi>)
              </>
            )
          )}
        </p>
        {item.details ? (
          <p className="moderation-details">
            <bdi>{item.details}</bdi>
          </p>
        ) : (
          <p className="hint">{t.queue.noDetails}</p>
        )}
        {entry && title && (
          <div className="moderation-entry">
            <p className="moderation-entry-title">
              <bdi lang={title.lang}>{title.text}</bdi>
            </p>
            {entry.url && link(entry.url)}
            <span
              className={`moderation-chip${entry.state === 'visible' ? '' : ' moderation-chip-warning'}`}
            >
              {t.states[entry.state]}
            </span>
          </div>
        )}
        <p className="moderation-count">
          {t.queue.openReports} <bdi>{count.format(item.openReports)}</bdi>
        </p>
        {item.memberSuspended && (
          <span className="moderation-chip moderation-chip-suspended">
            {t.queue.suspended}
          </span>
        )}
        <div className="moderation-actions">{buttons}</div>
        {confirmFor(item.reportId)}
      </li>
    );
  };

  return (
    <>
      <div className="moderation-messages" ref={messageRef} tabIndex={-1}>
        {message &&
          (message.tone === 'success' ? (
            <p role="status" className="moderation-notice">
              {message.text}
            </p>
          ) : (
            <p className="alert" role="alert">
              {message.text}
            </p>
          ))}
      </div>
      <Card
        className="admin-card moderation-queue"
        aria-labelledby={`${id}-queue`}
      >
        <div className="admin-card-head">
          <AppIcon name="warn" />
          <h2 id={`${id}-queue`}>{t.queue.title}</h2>
        </div>
        {!queue ? (
          <p className="alert" role="alert">
            {t.queue.unavailable}
          </p>
        ) : queue.items.length === 0 ? (
          <p className="hint">{t.queue.empty}</p>
        ) : (
          <ul className="moderation-list">{queue.items.map(report)}</ul>
        )}
        {queue && (queue.hasMore || offset > 0) && (
          <p className="moderation-paging">
            {offset > 0 && <a href={queueHref(0)}>{t.queue.first}</a>}
            {queue.hasMore && (
              <a href={queueHref(offset + pageSize)}>{t.queue.more}</a>
            )}
          </p>
        )}
      </Card>
      <Card
        className="admin-card moderation-holds"
        aria-labelledby={`${id}-holds`}
      >
        <div className="admin-card-head">
          <AppIcon name="lock" />
          <h2 id={`${id}-holds`}>{t.holds.title}</h2>
        </div>
        {!holds ? (
          <p className="alert" role="alert">
            {t.holds.unavailable}
          </p>
        ) : (
          <>
            <h3>{t.holds.entriesTitle}</h3>
            {holds.entries.length === 0 ? (
              <p className="hint">{t.holds.noEntries}</p>
            ) : (
              <ul className="moderation-list">
                {holds.entries.map((entry) => {
                  const title = titleIn(locale, entry.title, t.untitled);
                  return (
                    <li className="moderation-hold" key={entry.id}>
                      <p className="moderation-entry-title">
                        <bdi lang={title.lang}>{title.text}</bdi>
                      </p>
                      <p className="moderation-meta">
                        <bdi dir="ltr">@{entry.alias}</bdi> · {t.holds.since}{' '}
                        {when(entry.since)}
                      </p>
                      <div className="moderation-actions">
                        {actionButton(
                          'restore',
                          entry.id,
                          `${entry.alias}, ${title.text}`,
                        )}
                      </div>
                      {confirmFor(entry.id)}
                    </li>
                  );
                })}
              </ul>
            )}
            <h3>{t.holds.membersTitle}</h3>
            {holds.members.length === 0 ? (
              <p className="hint">{t.holds.noMembers}</p>
            ) : (
              <ul className="moderation-list">
                {holds.members.map((member) => (
                  <li className="moderation-hold" key={member.alias}>
                    <p className="moderation-meta">
                      <bdi dir="ltr">@{member.alias}</bdi> · {t.holds.since}{' '}
                      {when(member.since)}
                    </p>
                    <div className="moderation-actions">
                      {actionButton('lift', member.alias, member.alias)}
                    </div>
                    {confirmFor(member.alias)}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Card>
    </>
  );
}
