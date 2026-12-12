'use client';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Banner, Button, Card } from '@elzero/ui';
import type {
  CommunityStatus,
  FriendsResponse,
  LeaderboardResponse,
} from '@elzero/shared';
import type { Locale } from '../preferences';
import { communityText } from './community-text';
import {
  FriendsCard,
  type FriendNotice,
  type FriendsActions,
} from './friends-card';

type Action = (alias?: unknown) => Promise<string | null>;
type Notice = 'joined' | 'left' | 'aliasChanged' | FriendNotice;
export type CommunityActions = {
  join: (alias: unknown) => Promise<string | null>;
  alias: (alias: unknown) => Promise<string | null>;
  withdraw: () => Promise<string | null>;
} & FriendsActions;

export function CommunityView({
  locale,
  status,
  rows,
  actions,
  friends = null,
}: {
  locale: Locale;
  status: CommunityStatus;
  rows: LeaderboardResponse['rows'] | null;
  actions: CommunityActions;
  // GET /v1/community/friends for a member; null when that fetch failed.
  friends?: FriendsResponse | null;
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
    done: FriendNotice | null,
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

  return (
    <>
      <div className="community-messages" ref={messages} tabIndex={-1}>
        {error ? (
          <div id={`${id}-error`}>
            <Banner tone="danger">{t.errors[error] ?? t.errors.failed}</Banner>
          </div>
        ) : (
          notice && <Banner tone="success">{t.notices[notice]}</Banner>
        )}
      </div>
      <div className="habits-grid">
        {status.joined ? (
          <Card className="habits-card" aria-labelledby={`${id}-member`}>
            <h2 id={`${id}-member`}>{t.memberTitle}</h2>
            <p>
              {t.memberAs} <bdi dir="ltr">{status.alias}</bdi>
            </p>
            <form
              className="habits-card"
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
            <p className="hint">{t.withdrawHint}</p>
            <Button
              variant="outlined"
              disabled={pending}
              onClick={() => run(actions.withdraw, 'left')}
            >
              {t.withdraw}
            </Button>
          </Card>
        ) : (
          <Card className="habits-card" aria-labelledby={`${id}-invite`}>
            <h2 id={`${id}-invite`}>{t.inviteTitle}</h2>
            <p>{t.inviteBody}</p>
            {status.alias && (
              <p>
                {t.hiddenAs} <bdi dir="ltr">{status.alias}</bdi>
              </p>
            )}
            <form
              className="habits-card"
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
        )}
        <Card className="habits-card" aria-labelledby={`${id}-board`}>
          <h2 id={`${id}-board`}>{t.board}</h2>
          {!rows ? (
            <p className="hint">
              {status.joined ? t.boardError : t.boardMembersOnly}
            </p>
          ) : rows.length === 0 ? (
            <p className="hint">{t.empty}</p>
          ) : (
            <div className="community-table-wrap">
              <table
                className="community-table"
                aria-labelledby={`${id}-board`}
              >
                <thead>
                  <tr>
                    <th scope="col">{t.rank}</th>
                    <th scope="col">{t.alias}</th>
                    <th scope="col">{t.pct}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.rank}>
                      <td>{rank.format(row.rank)}</td>
                      <td>
                        <bdi dir="ltr">{row.alias}</bdi>
                      </td>
                      <td>{pct.format(row.full_track_pct / 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        {status.joined && (
          <FriendsCard
            locale={locale}
            friends={friends}
            actions={actions}
            onOutcome={friendOutcome}
          />
        )}
      </div>
    </>
  );
}
