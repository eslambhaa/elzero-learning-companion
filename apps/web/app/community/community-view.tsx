'use client';
import { useId, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Banner, Button, Card } from '@elzero/ui';
import type { CommunityStatus, LeaderboardResponse } from '@elzero/shared';
import type { Locale } from '../preferences';
import { communityText } from './community-text';

type Action = (alias?: unknown) => Promise<string | null>;
export type CommunityActions = {
  join: (alias: unknown) => Promise<string | null>;
  alias: (alias: unknown) => Promise<string | null>;
  withdraw: () => Promise<string | null>;
};

export function CommunityView({
  locale,
  status,
  rows,
  actions,
}: {
  locale: Locale;
  status: CommunityStatus;
  rows: LeaderboardResponse['rows'] | null;
  actions: CommunityActions;
}) {
  const t = communityText[locale];
  const router = useRouter();
  const id = useId();
  const [consent, setConsent] = useState(false);
  const [alias, setAlias] = useState(status.alias ?? '');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (action: Action, value?: string) =>
    start(async () => {
      const result = await action(value);
      setError(result);
      if (!result) router.refresh();
    });
  const pct = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en', {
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
        aria-describedby={`${id}-alias-hint`}
      />
      <p className="hint" id={`${id}-alias-hint`}>
        {t.aliasHint}
      </p>
    </div>
  );

  return (
    <div className="habits-grid">
      {error && (
        <Banner tone="danger">{t.errors[error] ?? t.errors.failed}</Banner>
      )}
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
              run(actions.alias, alias);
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
            onClick={() => run(actions.withdraw)}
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
              if (consent) run(actions.join, alias);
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
          <p className="hint">{t.boardError}</p>
        ) : rows.length === 0 ? (
          <p className="hint">{t.empty}</p>
        ) : (
          <table className="community-table">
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
                  <td>{row.rank}</td>
                  <td>
                    <bdi dir="ltr">{row.alias}</bdi>
                  </td>
                  <td>{pct.format(row.full_track_pct)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
