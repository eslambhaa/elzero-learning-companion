'use client';
import { useId, useState, type ReactNode } from 'react';
import { Banner, Button, ProgressBar, StatusBadge } from '@elzero/ui';
import {
  challengeVersionFor,
  friendChallengeKeys,
  type FriendChallengesResponse,
} from '@elzero/shared';
import {
  challengeDescription,
  challengeTitle,
} from '../dashboard/dashboard-copy';
import type { Locale } from '../preferences';
import { communityText } from './community-text';

// Friend challenges (#123, 34b): a side-by-side view of the same #28
// challenge with one friend, verified passes only, no extra XP and no winner.
// Challenge ids stay in the closures passed to onAction; the markup holds
// only aliases, titles and capped progress.
export type FriendChallenge = FriendChallengesResponse['challenges'][number];
export type ChallengeActionKind = 'accept' | 'decline' | 'cancel' | 'leave';

const fill = (template: string, values: Record<string, string>) =>
  template.replace(
    /\{(\w+)\}/g,
    (match, name: string) => values[name] ?? match,
  );
const numbersOf = (locale: Locale) => (locale === 'ar' ? 'ar-EG' : 'en');

/**
 * The challenge's title and what counts. The dashboard's copy wherever it
 * knows the key (#82c); otherwise a title by kind, so a monthly challenge is
 * never called a weekly one and the raw key is never shown.
 */
export function challengeCopy(
  locale: Locale,
  key: string,
  kind: string,
  target: number,
): { title: string; description: string | null } {
  const known = challengeDescription(locale, key, target);
  if (known) return { title: challengeTitle(locale, key), description: known };
  const c = communityText[locale].challenges;
  const values = {
    target: new Intl.NumberFormat(numbersOf(locale)).format(target),
  };
  return kind === 'monthly'
    ? { title: c.monthlyTitle, description: fill(c.monthlyDescription, values) }
    : { title: c.weeklyTitle, description: fill(c.weeklyDescription, values) };
}

const dayMs = 24 * 60 * 60 * 1000;
/**
 * The last day of the period, from period_end (exclusive). period_end is
 * already a local date in the inviter's zone, so it is worked out and
 * formatted in UTC so the runtime's zone never shifts it.
 */
function lastDayOf(locale: Locale, periodEnd: string) {
  const [year, month, day] = periodEnd.split('-').map(Number);
  return new Intl.DateTimeFormat(numbersOf(locale), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year!, month! - 1, day!) - dayMs));
}

const tones = {
  pending: 'info',
  active: 'success',
  finished: 'neutral',
} as const;

export function ChallengesSection({
  locale,
  challenges,
  busy,
  onAction,
}: {
  locale: Locale;
  // GET /v1/community/challenges; null when that read failed.
  challenges: FriendChallengesResponse | null;
  busy: boolean;
  onAction: (kind: ChallengeActionKind, row: FriendChallenge) => void;
}) {
  const c = communityText[locale].challenges;
  const id = useId();
  const count = new Intl.NumberFormat(numbersOf(locale));
  const separator = locale === 'ar' ? '، ' : ', ';

  const side = (
    who: ReactNode,
    whoText: string,
    progress: number,
    target: number,
    bar: boolean,
  ) => (
    <div className="friend-challenge-side">
      <div className="friend-challenge-progress">
        <span>{who}</span>
        <span className="friend-challenge-numbers">
          <bdi dir="ltr">
            {count.format(progress)} / {count.format(target)}
          </bdi>
          {progress >= target && (
            <StatusBadge tone="success">{c.completed}</StatusBadge>
          )}
        </span>
      </div>
      {bar && (
        <ProgressBar
          value={Math.min(100, (progress * 100) / target)}
          label={fill(c.progressOf, {
            who: whoText,
            progress: count.format(progress),
            target: count.format(target),
          })}
        />
      )}
    </div>
  );

  const item = (row: FriendChallenge) => {
    const { title, description } = challengeCopy(
      locale,
      row.key,
      row.kind,
      row.target,
    );
    const shared = row.state !== 'pending';
    const control = (
      label: string,
      onClick: () => void,
      variant: 'filled' | 'outlined' = 'outlined',
    ) => (
      <Button
        variant={variant}
        disabled={busy}
        aria-busy={busy || undefined}
        aria-label={`${label} ${row.alias}${separator}${title}`}
        onClick={onClick}
      >
        {label}
      </Button>
    );
    const controls =
      row.state === 'pending' && row.role === 'received' ? (
        <>
          {control(c.accept, () => onAction('accept', row), 'filled')}
          {control(c.decline, () => onAction('decline', row))}
        </>
      ) : row.state === 'pending' ? (
        control(c.cancel, () => onAction('cancel', row))
      ) : row.state === 'active' ? (
        control(c.leave, () => onAction('leave', row))
      ) : null;
    return (
      <li className="friend-challenge-item" key={row.challenge_id}>
        <div className="friend-challenge-head">
          <h4>{title}</h4>
          <StatusBadge tone={tones[row.state]}>
            {c.states[row.state]}
          </StatusBadge>
        </div>
        <p className="friend-challenge-with">
          {row.role === 'sent' ? c.sentTo : c.from}{' '}
          <bdi dir="ltr">{row.alias}</bdi>
        </p>
        {!shared && description && <p className="hint">{description}</p>}
        {side(c.you, c.you, row.my_progress, row.target, shared)}
        {shared &&
          row.friend_progress !== null &&
          side(
            <bdi dir="ltr">{row.alias}</bdi>,
            `\u2068${row.alias}\u2069`,
            row.friend_progress,
            row.target,
            true,
          )}
        <p className="hint">
          <time dateTime={row.ends_at}>
            {c.lastDay} {lastDayOf(locale, row.period_end)}
          </time>
        </p>
        {controls && <div className="friend-challenge-actions">{controls}</div>}
      </li>
    );
  };

  return (
    <section
      className="friends-section friend-challenges"
      aria-labelledby={`${id}-challenges`}
    >
      <h3 id={`${id}-challenges`}>{c.title}</h3>
      {!challenges ? (
        <Banner tone="warning">{c.loadError}</Banner>
      ) : challenges.challenges.length === 0 ? (
        <p className="hint">{c.empty}</p>
      ) : (
        <ul className="friend-challenge-list">
          {challenges.challenges.map(item)}
        </ul>
      )}
    </section>
  );
}

/** The body of the Challenge dialog: one of the #28 challenges, by key. */
export function ChallengePicker({
  locale,
  busy,
  onSubmit,
  onCancel,
}: {
  locale: Locale;
  // The friend's alias; the dialog title shows it.
  alias: string;
  busy: boolean;
  onSubmit: (key: string) => void;
  onCancel: () => void;
}) {
  const text = communityText[locale];
  const c = text.challenges;
  const id = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  // The version in effect today, for the target shown; the API decides the
  // period, version and target when the challenge is sent.
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form
      className="friend-challenge-picker"
      onSubmit={(event) => {
        event.preventDefault();
        if (chosen && !busy) onSubmit(chosen);
      }}
    >
      <fieldset className="friend-challenge-options">
        <legend>{c.pickLegend}</legend>
        {friendChallengeKeys.map((key) => {
          const seed = challengeVersionFor(key, today);
          if (!seed) return null;
          const { title, description } = challengeCopy(
            locale,
            key,
            seed.kind,
            seed.target,
          );
          return (
            <label key={key} className="friend-challenge-option">
              <input
                type="radio"
                name={`${id}-key`}
                value={key}
                checked={chosen === key}
                onChange={() => setChosen(key)}
                required
              />
              <span className="friend-challenge-option-text">
                <span className="friend-challenge-option-title">{title}</span>
                {description && <span className="hint">{description}</span>}
              </span>
            </label>
          );
        })}
      </fieldset>
      <p className="hint">{c.verifiedOnly}</p>
      <div className="friends-dialog-actions">
        <Button variant="text" onClick={onCancel}>
          {text.friends.cancel}
        </Button>
        <Button
          type="submit"
          disabled={!chosen || busy}
          aria-busy={busy || undefined}
        >
          {c.send}
        </Button>
      </div>
    </form>
  );
}
