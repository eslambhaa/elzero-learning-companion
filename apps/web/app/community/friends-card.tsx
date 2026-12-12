'use client';
import {
  useId,
  useRef,
  useState,
  useTransition,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { Banner, Button, Card } from '@elzero/ui';
import type {
  FriendsResponse,
  MemberSearchResponse,
  ReportReason,
} from '@elzero/shared';
import type { Locale } from '../preferences';
import { communityText } from './community-text';

// Friends, blocks and reports (#34, 34a). Every action goes through a server
// action that forwards only the learner's choice; the API decides the rest.
export type FriendsActions = {
  findMember: (
    alias: unknown,
  ) => Promise<{ member: MemberSearchResponse | null } | { error: string }>;
  requestFriend: (alias: unknown) => Promise<string | null>;
  acceptRequest: (id: unknown) => Promise<string | null>;
  declineRequest: (id: unknown) => Promise<string | null>;
  cancelRequest: (id: unknown) => Promise<string | null>;
  removeFriend: (alias: unknown) => Promise<string | null>;
  block: (alias: unknown) => Promise<string | null>;
  unblock: (alias: unknown) => Promise<string | null>;
  report: (
    alias: unknown,
    reason: unknown,
    details: unknown,
  ) => Promise<string | null>;
};
export type FriendNotice =
  | 'requestSent'
  | 'requestCancelled'
  | 'accepted'
  | 'declined'
  | 'removed'
  | 'blocked'
  | 'unblocked'
  | 'reported';
// error: a communityText.errors key; notice: null clears the messages.
export type FriendOutcome = (
  error: string | null,
  notice: FriendNotice | null,
  refresh: boolean,
) => void;

const reasons = [
  'harassment',
  'spam',
  'inappropriate',
  'impersonation',
  'other',
] as const satisfies readonly ReportReason[];
const detailsMax = 500;

// A modal <dialog>: the browser traps focus and closes it on Escape (the
// cancel event); on close, focus returns to the button that opened it.
function useDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const [alias, setAlias] = useState<string | null>(null);
  return {
    ref,
    alias,
    open(target: string, from: HTMLElement) {
      trigger.current = from;
      setAlias(target);
      ref.current?.showModal();
    },
    close() {
      ref.current?.close();
    },
    onClose() {
      setAlias(null);
      trigger.current?.focus();
    },
  };
}

export function FriendsCard({
  locale,
  friends,
  actions,
  onOutcome,
}: {
  locale: Locale;
  friends: FriendsResponse | null;
  actions: FriendsActions;
  onOutcome: FriendOutcome;
}) {
  const t = communityText[locale].friends;
  const id = useId();
  const [busy, start] = useTransition();
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState<string | null>(null);
  const [result, setResult] = useState<MemberSearchResponse | null>(null);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const blockDialog = useDialog();
  const removeDialog = useDialog();
  const reportDialog = useDialog();
  const numbers = locale === 'ar' ? 'ar-EG' : 'en';
  const pct = new Intl.NumberFormat(numbers, {
    style: 'percent',
    maximumFractionDigits: 1,
  });
  const count = new Intl.NumberFormat(numbers);

  const lookUp = async (alias: string) => {
    const outcome = await actions.findMember(alias);
    if (!outcome || 'error' in outcome) {
      setResult(null);
      setSearched(null);
      onOutcome(outcome?.error ?? 'failed', null, false);
      return;
    }
    setSearched(alias);
    setResult(outcome.member);
  };
  const search = (alias: string) =>
    start(async () => {
      onOutcome(null, null, false);
      await lookUp(alias.trim());
    });
  // Runs one action; on success the lists refresh and an open search result
  // is looked up again so its buttons match the new relation.
  const act = (task: () => Promise<string | null>, done: FriendNotice) =>
    start(async () => {
      const error = await task();
      onOutcome(error, error ? null : done, !error);
      if (!error && searched) await lookUp(searched);
    });

  const button = (
    label: string,
    alias: string,
    onClick: (event: MouseEvent<HTMLButtonElement>) => void,
    variant: 'filled' | 'tonal' | 'outlined' | 'text' = 'text',
  ) => (
    <Button
      variant={variant}
      disabled={busy}
      aria-busy={busy || undefined}
      aria-label={`${label} ${alias}`}
      onClick={onClick}
    >
      {label}
    </Button>
  );
  const blockButton = (alias: string) =>
    button(t.block, alias, (event) =>
      blockDialog.open(alias, event.currentTarget),
    );
  const reportButton = (alias: string) =>
    button(t.report, alias, (event) => {
      // A fresh report form each time.
      setReason(null);
      setDetails('');
      reportDialog.open(alias, event.currentTarget);
    });
  const row = (
    alias: string,
    percent: number | null,
    controls: ReactNode,
    key = alias,
  ) => (
    <li className="friends-row" key={key}>
      <span className="friends-who">
        <bdi dir="ltr">{alias}</bdi>
        {percent !== null && (
          <span className="friends-pct">
            {t.pct} {pct.format(percent / 100)}
          </span>
        )}
      </span>
      <span className="friends-actions">{controls}</span>
    </li>
  );
  const requestControls = (alias: string, requestId: string) => (
    <>
      {button(
        t.accept,
        alias,
        () => act(() => actions.acceptRequest(requestId), 'accepted'),
        'filled',
      )}
      {button(t.decline, alias, () =>
        act(() => actions.declineRequest(requestId), 'declined'),
      )}
      {blockButton(alias)}
      {reportButton(alias)}
    </>
  );
  const cancelButton = (alias: string, requestId: string) =>
    button(
      t.cancel,
      alias,
      () => act(() => actions.cancelRequest(requestId), 'requestCancelled'),
      'outlined',
    );

  const resultControls = (member: MemberSearchResponse) => {
    const { alias, relation, request_id: requestId } = member;
    return (
      <>
        {relation === 'none' &&
          button(
            t.addFriend,
            alias,
            () => act(() => actions.requestFriend(alias), 'requestSent'),
            'filled',
          )}
        {relation === 'outgoing' && requestId && (
          <>
            <span className="friends-badge">{t.requestSent}</span>
            {cancelButton(alias, requestId)}
          </>
        )}
        {relation === 'incoming' && requestId && (
          <>
            {button(
              t.accept,
              alias,
              () => act(() => actions.acceptRequest(requestId), 'accepted'),
              'filled',
            )}
            {button(t.decline, alias, () =>
              act(() => actions.declineRequest(requestId), 'declined'),
            )}
          </>
        )}
        {relation === 'friend' && (
          <span className="friends-badge">{t.isFriend}</span>
        )}
        {blockButton(alias)}
        {reportButton(alias)}
      </>
    );
  };

  const lists = friends && (
    <>
      <section className="friends-section" aria-labelledby={`${id}-requests`}>
        <h3 id={`${id}-requests`}>{t.requestsTitle}</h3>
        {friends.incoming.length === 0 && friends.outgoing.length === 0 ? (
          <p className="hint">{t.noRequests}</p>
        ) : (
          <>
            {friends.incoming.length > 0 && (
              <>
                <h4 className="friends-subhead">{t.received}</h4>
                <ul className="friends-list">
                  {friends.incoming.map((request) =>
                    row(
                      request.alias,
                      request.full_track_pct,
                      requestControls(request.alias, request.request_id),
                      request.request_id,
                    ),
                  )}
                </ul>
              </>
            )}
            {friends.outgoing.length > 0 && (
              <>
                <h4 className="friends-subhead">{t.sent}</h4>
                <ul className="friends-list">
                  {friends.outgoing.map((request) =>
                    row(
                      request.alias,
                      request.full_track_pct,
                      cancelButton(request.alias, request.request_id),
                      request.request_id,
                    ),
                  )}
                </ul>
              </>
            )}
          </>
        )}
      </section>
      <section className="friends-section" aria-labelledby={`${id}-friends`}>
        <h3 id={`${id}-friends`}>{t.friendsTitle}</h3>
        {friends.friends.length === 0 ? (
          <p className="hint">{t.noFriends}</p>
        ) : (
          <ul className="friends-list">
            {friends.friends.map((friend) =>
              row(
                friend.alias,
                friend.full_track_pct,
                <>
                  {button(t.remove, friend.alias, (event) =>
                    removeDialog.open(friend.alias, event.currentTarget),
                  )}
                  {blockButton(friend.alias)}
                  {reportButton(friend.alias)}
                </>,
              ),
            )}
          </ul>
        )}
      </section>
      <details className="friends-blocked">
        <summary>
          {t.blockedTitle} ({count.format(friends.blocked.length)})
        </summary>
        {friends.blocked.length === 0 ? (
          <p className="hint">{t.noBlocked}</p>
        ) : (
          <ul className="friends-list">
            {friends.blocked.map((blocked) =>
              row(
                blocked.alias,
                null,
                <>
                  {button(
                    t.unblock,
                    blocked.alias,
                    () =>
                      act(() => actions.unblock(blocked.alias), 'unblocked'),
                    'outlined',
                  )}
                  {reportButton(blocked.alias)}
                </>,
              ),
            )}
          </ul>
        )}
      </details>
    </>
  );

  return (
    <Card className="habits-card friends-card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t.title}</h2>
      <section className="friends-section" aria-labelledby={`${id}-find`}>
        <h3 id={`${id}-find`}>{t.findTitle}</h3>
        <form
          className="friends-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (query.trim()) search(query);
          }}
        >
          <div className="field">
            <label htmlFor={`${id}-alias`}>{t.searchLabel}</label>
            <input
              id={`${id}-alias`}
              dir="ltr"
              maxLength={20}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              aria-describedby={`${id}-alias-hint`}
            />
            <p className="hint" id={`${id}-alias-hint`}>
              {t.searchHint}
            </p>
          </div>
          <Button
            type="submit"
            variant="tonal"
            disabled={busy || !query.trim()}
            aria-busy={busy || undefined}
          >
            {t.search}
          </Button>
        </form>
        <div role="status" aria-label={t.result}>
          {searched &&
            (result ? (
              <ul className="friends-list">
                {row(
                  result.alias,
                  result.full_track_pct,
                  resultControls(result),
                )}
              </ul>
            ) : (
              <p className="hint">{t.notFound}</p>
            ))}
        </div>
      </section>
      {friends ? lists : <Banner tone="warning">{t.loadError}</Banner>}

      <dialog
        ref={blockDialog.ref}
        className="friends-dialog"
        aria-labelledby={`${id}-block-title`}
        aria-describedby={`${id}-block-body`}
        onClose={blockDialog.onClose}
      >
        <h3 id={`${id}-block-title`}>
          {t.blockTitle}{' '}
          {blockDialog.alias && <bdi dir="ltr">{blockDialog.alias}</bdi>}
        </h3>
        <p id={`${id}-block-body`}>{t.blockBody}</p>
        <div className="friends-dialog-actions">
          <Button variant="text" onClick={blockDialog.close}>
            {t.cancel}
          </Button>
          <Button
            className="friends-danger"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => {
              const alias = blockDialog.alias;
              blockDialog.close();
              if (alias) act(() => actions.block(alias), 'blocked');
            }}
          >
            {t.block}
          </Button>
        </div>
      </dialog>

      <dialog
        ref={removeDialog.ref}
        className="friends-dialog"
        aria-labelledby={`${id}-remove-title`}
        aria-describedby={`${id}-remove-body`}
        onClose={removeDialog.onClose}
      >
        <h3 id={`${id}-remove-title`}>
          {t.removeTitle}{' '}
          {removeDialog.alias && <bdi dir="ltr">{removeDialog.alias}</bdi>}
        </h3>
        <p id={`${id}-remove-body`}>{t.removeBody}</p>
        <div className="friends-dialog-actions">
          <Button variant="text" onClick={removeDialog.close}>
            {t.cancel}
          </Button>
          <Button
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => {
              const alias = removeDialog.alias;
              removeDialog.close();
              if (alias) act(() => actions.removeFriend(alias), 'removed');
            }}
          >
            {t.remove}
          </Button>
        </div>
      </dialog>

      <dialog
        ref={reportDialog.ref}
        className="friends-dialog"
        aria-labelledby={`${id}-report-title`}
        onClose={reportDialog.onClose}
      >
        <form
          className="friends-report"
          onSubmit={(event) => {
            event.preventDefault();
            const alias = reportDialog.alias;
            if (!alias || !reason) return;
            const note = details;
            reportDialog.close();
            act(() => actions.report(alias, reason, note), 'reported');
          }}
        >
          <h3 id={`${id}-report-title`}>
            {t.reportTitle}{' '}
            {reportDialog.alias && <bdi dir="ltr">{reportDialog.alias}</bdi>}
          </h3>
          <fieldset className="friends-reasons">
            <legend>{t.reasonLegend}</legend>
            {reasons.map((value) => (
              <label key={value} className="friends-reason">
                <input
                  type="radio"
                  name={`${id}-reason`}
                  value={value}
                  checked={reason === value}
                  onChange={() => setReason(value)}
                  required
                />
                {t.reasons[value]}
              </label>
            ))}
          </fieldset>
          <div className="field">
            <label htmlFor={`${id}-details`}>{t.detailsLabel}</label>
            <textarea
              id={`${id}-details`}
              rows={3}
              maxLength={500}
              value={details}
              onChange={(event) => setDetails(event.target.value)}
              aria-describedby={`${id}-details-count`}
            />
            <p className="hint" id={`${id}-details-count`} aria-live="polite">
              {count.format(detailsMax - details.length)} {t.characters}
            </p>
          </div>
          <p className="hint">{t.reportNote}</p>
          <div className="friends-dialog-actions">
            <Button variant="text" onClick={reportDialog.close}>
              {t.cancel}
            </Button>
            <Button
              type="submit"
              disabled={busy || !reason}
              aria-busy={busy || undefined}
            >
              {t.submit}
            </Button>
          </div>
        </form>
      </dialog>
    </Card>
  );
}
