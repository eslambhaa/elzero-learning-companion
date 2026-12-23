'use client';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AppIcon, Banner, Button, Card } from '@elzero/ui';
import { communityConfig } from '@elzero/shared';
import type {
  CommunityStatus,
  FriendChallengesResponse,
  FriendsResponse,
  LeaderboardResponse,
  ShowcaseListResponse,
  ShowcaseMineResponse,
} from '@elzero/shared';
import type { Locale } from '../preferences';
import { communityText } from './community-text';
import {
  FriendsCard,
  type FriendNotice,
  type FriendsActions,
} from './friends-card';
import { MyShowcaseCard, type MyShowcaseActions } from './my-showcase-card';
import {
  ShowcaseCard,
  type ShowcaseActions,
  type ShowcaseNotice,
} from './showcase-card';

type Action = (alias?: unknown) => Promise<string | null>;
type Notice =
  'joined' | 'left' | 'aliasChanged' | FriendNotice | ShowcaseNotice;
export type CommunityActions = {
  join: (alias: unknown) => Promise<string | null>;
  alias: (alias: unknown) => Promise<string | null>;
  withdraw: () => Promise<string | null>;
} & FriendsActions &
  ShowcaseActions &
  MyShowcaseActions;

export function CommunityView({
  locale,
  status,
  rows,
  actions,
  friends = null,
  challenges,
  showcase,
  showcaseOffset = 0,
  myShowcase,
}: {
  locale: Locale;
  status: CommunityStatus;
  rows: LeaderboardResponse['rows'] | null;
  actions: CommunityActions;
  // GET /v1/community/friends for a member; null when that fetch failed.
  friends?: FriendsResponse | null;
  // GET /v1/community/challenges for a member; null when that fetch failed.
  // Left out (undefined), the Challenges section is not shown: the friends
  // card then renders as it did before #123.
  challenges?: FriendChallengesResponse | null;
  // The project showcase (#124) and the learner's own projects: null when
  // that read failed; left out when it was not read, and then no card shows.
  showcase?: ShowcaseListResponse | null;
  showcaseOffset?: number;
  myShowcase?: ShowcaseMineResponse | null;
}) {
  const t = communityText[locale];
  const router = useRouter();
  const id = useId();
  const [consent, setConsent] = useState(false);
  const [alias, setAlias] = useState(status.alias ?? '');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, start] = useTransition();
  // The acted-on card is swapped after a refresh, so focus moves to the
  // outcome message, which stays mounted.
  const messages = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error || notice) messages.current?.focus();
  }, [error, notice]);
  const run = (action: Action, done: Notice, value?: string) =>
    start(async () => {
      const result = await action(value);
      setError(result);
      setNotice(result ? null : done);
      if (!result) router.refresh();
    });
  const friendOutcome = (
    result: string | null,
    done: FriendNotice | ShowcaseNotice | null,
    refresh: boolean,
  ) => {
    setError(result);
    setNotice(result ? null : done);
    if (refresh) router.refresh();
  };
  const aliasError = error === 'invalid_alias' || error === 'alias_taken';
  const number = locale === 'ar' ? 'ar-EG' : 'en';
  const rank = new Intl.NumberFormat(number);
  const pct = new Intl.NumberFormat(number, {
    style: 'percent',
    maximumFractionDigits: 1,
  });
  const aliasField = (
    <div className="field">
      <label htmlFor={`${id}-alias`}>{t.aliasLabel}</label>
      <input
        id={`${id}-alias`}
        dir="ltr"
        value={alias}
        onChange={(event) => setAlias(event.target.value)}
        maxLength={20}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={aliasError || undefined}
        aria-describedby={
          aliasError ? `${id}-alias-hint ${id}-error` : `${id}-alias-hint`
        }
      />
      <p className="hint" id={`${id}-alias-hint`}>
        {t.aliasHint}
      </p>
    </div>
  );

  // The learner's own row is marked only for a joined member; an invited
  // learner's reserved alias is never marked.
  const isSelf = (rowAlias: string) =>
    status.joined && rowAlias === status.alias;
  const board = (
    <Card
      className="community-card community-board"
      aria-labelledby={`${id}-board`}
    >
      <div className="community-card-head">
        <AppIcon name="achievements" />
        <h2 id={`${id}-board`}>{t.board}</h2>
        <span className="community-chip">
          {t.gateFrom}{' '}
          <bdi>{pct.format(communityConfig.joinThresholdPct / 100)}</bdi>{' '}
          {t.gateTrack}
        </span>
      </div>
      {!rows ? (
        <p className="hint">{t.boardError}</p>
      ) : rows.length === 0 ? (
        <p className="hint">{t.empty}</p>
      ) : (
        <div className="community-table-wrap">
          <table className="community-table" aria-labelledby={`${id}-board`}>
            <thead>
              <tr>
                <th scope="col">{t.rank}</th>
                <th scope="col">{t.alias}</th>
                <th scope="col">{t.pct}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const self = isSelf(row.alias);
                return (
                  <tr
                    key={row.rank}
                    className={self ? 'community-row-self' : undefined}
                  >
                    <td>
                      <bdi>{rank.format(row.rank)}</bdi>
                    </td>
                    <td>
                      <bdi dir="ltr">{row.alias}</bdi>
                      {self && <span className="community-you">{t.you}</span>}
                    </td>
                    <td>
                      <bdi>{pct.format(row.full_track_pct / 100)}</bdi>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );

  const messageRegion = (
    <div className="community-messages" ref={messages} tabIndex={-1}>
      {error ? (
        <div id={`${id}-error`}>
          <Banner tone="danger">{t.errors[error] ?? t.errors.failed}</Banner>
        </div>
      ) : (
        notice && <Banner tone="success">{t.notices[notice]}</Banner>
      )}
    </div>
  );
  // A moderator paused this learner's access (#124): one calm sentence and
  // no other community content, except a way to remove their own shared
  // projects, which always works (owner Q3).
  if (status.suspended)
    return (
      <>
        {messageRegion}
        <Card
          className="community-card community-suspended"
          aria-labelledby={`${id}-suspended`}
        >
          <div className="community-card-head">
            <span className="community-icon-tile">
              <AppIcon name="lock" />
            </span>
            <h2 id={`${id}-suspended`}>{t.suspended}</h2>
          </div>
          {myShowcase && (
            <MyShowcaseCard
              locale={locale}
              mine={myShowcase}
              actions={actions}
              onOutcome={friendOutcome}
              suspended
            />
          )}
        </Card>
      </>
    );
  const showcaseCards = showcase !== undefined && (
    <>
      <ShowcaseCard
        locale={locale}
        showcase={showcase}
        offset={showcaseOffset}
        actions={actions}
        onOutcome={friendOutcome}
      />
      {myShowcase !== undefined && (
        <MyShowcaseCard
          locale={locale}
          mine={myShowcase}
          actions={actions}
          onOutcome={friendOutcome}
        />
      )}
    </>
  );

  return (
    <>
      {messageRegion}
      {status.joined ? (
        <div className="community-layout">
          <Card
            className="community-card community-banner"
            aria-labelledby={`${id}-member`}
          >
            <div>
              <div className="community-card-head">
                <AppIcon name="user" />
                <h2 id={`${id}-member`}>
                  {t.memberAs} <bdi dir="ltr">{status.alias}</bdi>
                </h2>
              </div>
              <p>{t.identityHidden}</p>
              <p id={`${id}-withdraw-hint`}>{t.withdrawHint}</p>
            </div>
            <Button
              variant="outlined"
              className="community-withdraw"
              disabled={pending}
              aria-describedby={`${id}-withdraw-hint`}
              onClick={() => run(actions.withdraw, 'left')}
            >
              {t.withdraw}
            </Button>
          </Card>
          <div className="community-columns">
            <div className="community-main">
              {board}
              {showcaseCards}
            </div>
            <div className="community-side">
              <FriendsCard
                locale={locale}
                friends={friends}
                challenges={challenges}
                actions={actions}
                onOutcome={friendOutcome}
              />
              <Card
                className="community-card community-pseudonym"
                aria-labelledby={`${id}-pseudonym`}
              >
                <div className="community-card-head">
                  <AppIcon name="user" />
                  <h2 id={`${id}-pseudonym`}>{t.pseudonymTitle}</h2>
                </div>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    run(actions.alias, 'aliasChanged', alias);
                  }}
                >
                  {aliasField}
                  <Button type="submit" variant="tonal" disabled={pending}>
                    {t.change}
                  </Button>
                </form>
              </Card>
            </div>
          </div>
        </div>
      ) : (
        <div className="community-layout">
          <Card
            className="community-card community-invite"
            aria-labelledby={`${id}-invite`}
          >
            <div className="community-card-head">
              <span className="community-icon-tile">
                <AppIcon name="community" />
              </span>
              <h2 id={`${id}-invite`}>{t.inviteTitle}</h2>
            </div>
            <p>{t.inviteBody}</p>
            {status.alias && (
              <p>
                {t.hiddenAs} <bdi dir="ltr">{status.alias}</bdi>
              </p>
            )}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (consent) run(actions.join, 'joined', alias);
              }}
            >
              <h3>{t.stepConsent}</h3>
              <label className="community-consent">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                />
                {t.consentLabel}
              </label>
              <fieldset className="community-step" disabled={!consent}>
                <legend>
                  <h3>{t.stepAlias}</h3>
                </legend>
                {aliasField}
                <Button type="submit" disabled={pending || !consent || !alias}>
                  {t.join}
                </Button>
              </fieldset>
            </form>
          </Card>
          {board}
        </div>
      )}
    </>
  );
}
