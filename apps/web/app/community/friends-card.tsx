'use client';
import {
  useId,
  useState,
  useTransition,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { AppIcon, Banner, Button, Card, ModalDialog } from '@elzero/ui';
import type {
  FriendChallengesResponse,
  FriendsResponse,
  MemberSearchResponse,
  ReportReason,
} from '@elzero/shared';
import type { Locale } from '../preferences';
import {
  ChallengePicker,
  ChallengesSection,
  type ChallengeActionKind,
  type FriendChallenge,
} from './challenges-section';
import { communityText } from './community-text';

// Friends, blocks and reports (#34, 34a). Every action goes through a server
// action that forwards only the learner's choice; the API decides the rest.
export type FriendsActions = {
  findMember: (
    alias: unknown,
  ) => Promise<{ member: MemberSearchResponse | null } | { error: string }>;
  loadFriends: () => Promise<FriendsResponse | null>;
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
  // Friend challenges (#123).
  loadChallenges: () => Promise<FriendChallengesResponse | null>;
  challenge: (alias: unknown, key: unknown) => Promise<string | null>;
  acceptChallenge: (id: unknown) => Promise<string | null>;
  declineChallenge: (id: unknown) => Promise<string | null>;
  cancelChallenge: (id: unknown) => Promise<string | null>;
};
export type FriendNotice =
  | 'requestSent'
  | 'requestCancelled'
  | 'accepted'
  | 'declined'
  | 'removed'
  | 'blocked'
  | 'unblocked'
  | 'reported'
  | 'challengeSent'
  | 'challengeAccepted'
  | 'challengeDeclined'
  | 'challengeCancelled'
  | 'challengeLeft';
// error: a communityText.errors key; notice: null clears the messages;
// refresh: reload the whole page (the leaderboard too).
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
// The remaining count is announced only near the limit, not on every key.
const announceBelow = 20;

// What a successful action changes: the whole page (a block hides members
// from the leaderboard), only the friends lists, only the challenges, or
// nothing on screen.
type Scope = 'page' | 'friends' | 'challenges' | 'none';
// A leave dialog carries the challenge it ends (#123).
type Dialog = {
  kind: 'block' | 'remove' | 'report' | 'challenge' | 'leave';
  alias: string;
  challenge?: FriendChallenge;
};

// The search result's relation as the fresh lists show it.
const relationIn = (
  alias: string,
  lists: FriendsResponse,
): Pick<MemberSearchResponse, 'relation' | 'request_id'> => {
  const outgoing = lists.outgoing.find((r) => r.alias === alias);
  if (outgoing)
    return { relation: 'outgoing', request_id: outgoing.request_id };
  const incoming = lists.incoming.find((r) => r.alias === alias);
  if (incoming)
    return { relation: 'incoming', request_id: incoming.request_id };
  if (lists.friends.some((f) => f.alias === alias))
    return { relation: 'friend', request_id: undefined };
  return { relation: 'none', request_id: undefined };
};

// The alias a search is kept under: the stored alias (always lowercase),
// which the result's buttons pass to act, not the query as typed, since the
// server matches any case.
export const searchedAlias = (
  query: string,
  member: MemberSearchResponse | null,
) => member?.alias ?? query.toLowerCase();

export function FriendsCard({
  locale,
  friends,
  challenges,
  actions,
  onOutcome,
}: {
  locale: Locale;
  friends: FriendsResponse | null;
  // GET /v1/community/challenges; null when that read failed, undefined when
  // it was not made (no Challenges section).
  challenges?: FriendChallengesResponse | null;
  actions: FriendsActions;
  onOutcome: FriendOutcome;
}) {
  const text = communityText[locale];
  const t = text.friends;
  const c = text.challenges;
  const id = useId();
  const [busy, start] = useTransition();
  // The lists from the page, replaced by a fresh read after a request,
  // answer or cancel, and by the page's own after a full refresh.
  const [lists, setLists] = useState(friends);
  const [given, setGiven] = useState(friends);
  if (friends !== given) {
    setGiven(friends);
    setLists(friends);
  }
  // The same for the challenges (#123).
  const [challengeList, setChallengeList] = useState(challenges);
  const [givenChallenges, setGivenChallenges] = useState(challenges);
  if (challenges !== givenChallenges) {
    setGivenChallenges(challenges);
    setChallengeList(challenges);
  }
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState<string | null>(null);
  const [result, setResult] = useState<MemberSearchResponse | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [reportError, setReportError] = useState<string | null>(null);
  const numbers = locale === 'ar' ? 'ar-EG' : 'en';
  const pct = new Intl.NumberFormat(numbers, {
    style: 'percent',
    maximumFractionDigits: 1,
  });
  const count = new Intl.NumberFormat(numbers);

  const clearSearch = () => {
    setSearched(null);
    setResult(null);
  };
  const search = (alias: string) => {
    onOutcome(null, null, false);
    // Cleared first, so a repeated "Member found." is announced again.
    clearSearch();
    start(async () => {
      const outcome = await actions.findMember(alias);
      if (!outcome || 'error' in outcome) {
        clearSearch();
        onOutcome(outcome?.error ?? 'failed', null, false);
        return;
      }
      setSearched(searchedAlias(alias, outcome.member));
      setResult(outcome.member);
    });
  };
  // Runs one action. The previous outcome is cleared first, outside the
  // transition, so a repeated outcome (two accepts in a row) still moves
  // focus to the message and is announced. The open search result is updated
  // from what the action did, without searching again.
  const act = (
    task: () => Promise<string | null>,
    done: FriendNotice,
    scope: Scope,
    alias: string,
  ) => {
    onOutcome(null, null, false);
    start(async () => {
      const error = await task();
      if (error) {
        onOutcome(error, null, false);
        return;
      }
      const fresh = scope === 'friends' ? await actions.loadFriends() : null;
      if (fresh) setLists(fresh);
      const freshChallenges =
        scope === 'challenges' ? await actions.loadChallenges() : null;
      if (freshChallenges) setChallengeList(freshChallenges);
      if (alias === searched) {
        // Blocked or unblocked: search again to see them, if visible.
        if (done === 'blocked' || done === 'unblocked') clearSearch();
        else if (done === 'removed')
          setResult(
            (r) => r && { ...r, relation: 'none', request_id: undefined },
          );
        else if (scope === 'friends') {
          if (fresh)
            setResult((r) => r && { ...r, ...relationIn(alias, fresh) });
          else clearSearch();
        }
      }
      // A failed fresh read falls back to reloading the page.
      onOutcome(
        null,
        done,
        scope === 'page' ||
          (scope === 'friends' && !fresh) ||
          (scope === 'challenges' && !freshChallenges),
      );
    });
  };
  const closeDialog = () => {
    // A report keeps its dialog until the server answers.
    if (!busy) setDialog(null);
  };
  const sendReport = (alias: string, chosen: ReportReason) => {
    if (busy) return;
    setReportError(null);
    onOutcome(null, null, false);
    start(async () => {
      const error = await actions.report(alias, chosen, details);
      if (error) {
        setReportError(error);
        return;
      }
      setDialog(null);
      onOutcome(null, 'reported', false);
    });
  };
  // Accept, decline and cancel act at once; leaving asks first (#123).
  const actOnChallenge = (kind: ChallengeActionKind, row: FriendChallenge) => {
    const challengeId = row.challenge_id;
    if (kind === 'leave')
      setDialog({ kind: 'leave', alias: row.alias, challenge: row });
    else if (kind === 'accept')
      act(
        () => actions.acceptChallenge(challengeId),
        'challengeAccepted',
        'challenges',
        row.alias,
      );
    else if (kind === 'decline')
      act(
        () => actions.declineChallenge(challengeId),
        'challengeDeclined',
        'challenges',
        row.alias,
      );
    else
      act(
        () => actions.cancelChallenge(challengeId),
        'challengeCancelled',
        'challenges',
        row.alias,
      );
  };
  const left = detailsMax - details.length;
  // Dialog titles hold the alias, isolated so it reads LTR in Arabic.
  const titled = (title: string, alias: string) =>
    `${title} \u2068${alias}\u2069`;

  const button = (
    label: string,
    alias: string,
    onClick: (event: MouseEvent<HTMLButtonElement>) => void,
    variant: 'filled' | 'tonal' | 'outlined' | 'text' = 'outlined',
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
    button(t.block, alias, () => setDialog({ kind: 'block', alias }));
  const reportButton = (alias: string) =>
    button(t.report, alias, () => {
      // A fresh report form each time it opens.
      setReason(null);
      setDetails('');
      setReportError(null);
      setDialog({ kind: 'report', alias });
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
            {t.pct} <bdi>{pct.format(percent / 100)}</bdi>
          </span>
        )}
      </span>
      <span className="friends-actions">{controls}</span>
    </li>
  );
  const answerButtons = (alias: string, requestId: string) => (
    <>
      {button(
        t.accept,
        alias,
        () =>
          act(
            () => actions.acceptRequest(requestId),
            'accepted',
            'friends',
            alias,
          ),
        'filled',
      )}
      {button(t.decline, alias, () =>
        act(
          () => actions.declineRequest(requestId),
          'declined',
          'friends',
          alias,
        ),
      )}
    </>
  );
  const cancelButton = (alias: string, requestId: string) =>
    button(
      t.cancel,
      alias,
      () =>
        act(
          () => actions.cancelRequest(requestId),
          'requestCancelled',
          'friends',
          alias,
        ),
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
            () =>
              act(
                () => actions.requestFriend(alias),
                'requestSent',
                'friends',
                alias,
              ),
            'filled',
          )}
        {relation === 'outgoing' && requestId && (
          <>
            <span className="friends-badge">{t.requestSent}</span>
            {cancelButton(alias, requestId)}
          </>
        )}
        {relation === 'incoming' &&
          requestId &&
          answerButtons(alias, requestId)}
        {relation === 'friend' && (
          <span className="friends-badge">{t.isFriend}</span>
        )}
        {blockButton(alias)}
        {reportButton(alias)}
      </>
    );
  };

  const sections = lists && (
    <>
      <section className="friends-section" aria-labelledby={`${id}-requests`}>
        <h3 id={`${id}-requests`}>{t.requestsTitle}</h3>
        {lists.incoming.length === 0 && lists.outgoing.length === 0 ? (
          <p className="hint">{t.noRequests}</p>
        ) : (
          <>
            {lists.incoming.length > 0 && (
              <>
                <h4 className="friends-subhead">{t.received}</h4>
                <ul className="friends-list">
                  {lists.incoming.map((request) =>
                    row(
                      request.alias,
                      request.full_track_pct,
                      <>
                        {answerButtons(request.alias, request.request_id)}
                        {blockButton(request.alias)}
                        {reportButton(request.alias)}
                      </>,
                      request.request_id,
                    ),
                  )}
                </ul>
              </>
            )}
            {lists.outgoing.length > 0 && (
              <>
                <h4 className="friends-subhead">{t.sent}</h4>
                <ul className="friends-list">
                  {lists.outgoing.map((request) =>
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
      {challengeList !== undefined && (
        <ChallengesSection
          locale={locale}
          challenges={challengeList}
          busy={busy}
          onAction={actOnChallenge}
        />
      )}
      <section className="friends-section" aria-labelledby={`${id}-friends`}>
        <h3 id={`${id}-friends`}>{t.friendsTitle}</h3>
        {lists.friends.length === 0 ? (
          <p className="hint">{t.noFriends}</p>
        ) : (
          <ul className="friends-list">
            {lists.friends.map((friend) =>
              row(
                friend.alias,
                friend.full_track_pct,
                <>
                  {button(
                    c.challenge,
                    friend.alias,
                    () => setDialog({ kind: 'challenge', alias: friend.alias }),
                    'tonal',
                  )}
                  {button(t.remove, friend.alias, () =>
                    setDialog({ kind: 'remove', alias: friend.alias }),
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
          {t.blockedTitle} ({count.format(lists.blocked.length)})
        </summary>
        {lists.blocked.length === 0 ? (
          <p className="hint">{t.noBlocked}</p>
        ) : (
          <ul className="friends-list">
            {lists.blocked.map((blocked) =>
              row(
                blocked.alias,
                null,
                <>
                  {button(
                    t.unblock,
                    blocked.alias,
                    () =>
                      act(
                        () => actions.unblock(blocked.alias),
                        'unblocked',
                        'page',
                        blocked.alias,
                      ),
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

  // One modal at a time, on the shared ModalDialog (a native dialog element: focus
  // stays inside, Esc closes it, focus returns to the opener).
  const confirm = (
    body: string,
    label: string,
    onConfirm: () => void,
    className?: string,
  ) => (
    <>
      <p>{body}</p>
      <div className="friends-dialog-actions">
        {/* Block and remove open on the safe choice. */}
        <Button variant="text" onClick={closeDialog} data-autofocus>
          {t.cancel}
        </Button>
        <Button className={className} onClick={onConfirm}>
          {label}
        </Button>
      </div>
    </>
  );
  const dialogTitle = !dialog
    ? t.title
    : titled(
        dialog.kind === 'block'
          ? t.blockTitle
          : dialog.kind === 'remove'
            ? t.removeTitle
            : dialog.kind === 'challenge'
              ? c.dialogTitle
              : dialog.kind === 'leave'
                ? c.leaveTitle
                : t.reportTitle,
        dialog.alias,
      );
  const dialogBody = (open: Dialog) => {
    const { alias } = open;
    if (open.kind === 'block')
      return confirm(
        t.blockBody,
        t.block,
        () => {
          setDialog(null);
          act(() => actions.block(alias), 'blocked', 'page', alias);
        },
        // Filled --danger with --surface text: --surface stands in for M3
        // on-error, as no on-error variable exists.
        'friends-danger',
      );
    if (open.kind === 'remove')
      return confirm(t.removeBody, t.remove, () => {
        setDialog(null);
        act(() => actions.removeFriend(alias), 'removed', 'page', alias);
      });
    // Friend challenges (#123): the picker sends the alias and key only.
    if (open.kind === 'challenge')
      return (
        <ChallengePicker
          locale={locale}
          alias={alias}
          busy={busy}
          onCancel={closeDialog}
          onSubmit={(key) => {
            setDialog(null);
            act(
              () => actions.challenge(alias, key),
              'challengeSent',
              'challenges',
              alias,
            );
          }}
        />
      );
    if (open.kind === 'leave') {
      const challengeId = open.challenge?.challenge_id;
      return confirm(c.leaveBody, c.leave, () => {
        setDialog(null);
        if (challengeId)
          act(
            () => actions.cancelChallenge(challengeId),
            'challengeLeft',
            'challenges',
            alias,
          );
      });
    }
    return (
      <form
        className="friends-report"
        onSubmit={(event) => {
          event.preventDefault();
          if (reason) sendReport(alias, reason);
        }}
      >
        {reportError && (
          <Banner tone="danger">
            {text.errors[reportError] ?? text.errors.failed}
          </Banner>
        )}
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
            maxLength={detailsMax}
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            aria-describedby={`${id}-details-count ${id}-report-note`}
          />
          <p className="hint" id={`${id}-details-count`}>
            {t.charactersLeft} {count.format(left)}
          </p>
          <p className="ui-visually-hidden" aria-live="polite">
            {left <= announceBelow
              ? `${t.charactersLeft} ${count.format(left)}`
              : ''}
          </p>
        </div>
        <p className="hint" id={`${id}-report-note`}>
          {t.reportNote}
        </p>
        <div className="friends-dialog-actions">
          <Button variant="text" onClick={closeDialog}>
            {t.cancel}
          </Button>
          <Button
            type="submit"
            disabled={!reason}
            aria-busy={busy || undefined}
          >
            {t.submit}
          </Button>
        </div>
      </form>
    );
  };

  return (
    <Card
      className="community-card friends-card"
      aria-labelledby={`${id}-title`}
    >
      <div className="community-card-head">
        <AppIcon name="community" />
        <h2 id={`${id}-title`}>{t.title}</h2>
      </div>
      <section className="friends-section" aria-labelledby={`${id}-find`}>
        <h3 id={`${id}-find`}>{t.findTitle}</h3>
        <form
          className="friends-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (query.trim()) search(query.trim());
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
              autoCapitalize="none"
              autoCorrect="off"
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
        {/* Only this short text is live; the result row and its buttons
            are outside it. */}
        <p role="status" className={result ? 'ui-visually-hidden' : 'hint'}>
          {searched ? (result ? t.found : t.notFound) : ''}
        </p>
        {searched && result && (
          <ul className="friends-list" aria-label={t.result}>
            {row(result.alias, result.full_track_pct, resultControls(result))}
          </ul>
        )}
      </section>
      {lists ? sections : <Banner tone="warning">{t.loadError}</Banner>}
      <hr className="community-divider" />
      <p className="community-scope">
        <AppIcon name="info" />
        {t.scopeNote}
      </p>

      <ModalDialog
        open={dialog !== null}
        onClose={closeDialog}
        title={dialogTitle}
        closeLabel={t.close}
        className="friends-modal"
      >
        {dialog && dialogBody(dialog)}
      </ModalDialog>
    </Card>
  );
}
