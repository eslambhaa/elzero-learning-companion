import Link from 'next/link';
import type { ReactNode } from 'react';
import { Banner, ProgressBar } from '@elzero/ui';
import type { ProgressResponse } from '@elzero/shared';
import { dashboardText, unclassifiedLabel } from './dashboard/dashboard-copy';
import { habitsText } from './habits-view';
import type { Locale } from './preferences';

// Track sub-cards shared by the Dashboard (#82a) and Progress (#82b). A server
// module: the cards only render the progress result the page fetched. Every
// value the API does not return is left out or named as not available, never
// shown as 0 or 0%.

type Failure = { ok: false; error: string };
export type Breakdown = ProgressResponse['completion']['full'];
type Ratio = ProgressResponse['weighted']['full'];

/** A card head: icon and h2 at the start, an optional action at the end. */
export function CardHead({
  id,
  icon,
  title,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="habits-card-head dashboard-card-head">
      <div className="habits-card-title">
        {icon}
        <h2 id={id}>{title}</h2>
      </div>
      {children}
    </div>
  );
}

/** The sign-in hint or the error banner for a failed card. */
export function CardFailed({
  result,
  locale,
}: {
  result: Failure;
  locale: Locale;
}) {
  const t = habitsText[locale];
  return result.error === 'unauthenticated' ? (
    <p className="hint">{t.signIn}</p>
  ) : (
    <Banner tone="warning">{t.error}</Banner>
  );
}

const floor = (percent: number | null | undefined) =>
  percent === null || percent === undefined ? null : Math.floor(percent);

export function TrackCard({
  title,
  breakdown,
  released,
  unclassified,
  community,
  locale,
}: {
  title: string;
  breakdown: Breakdown | null;
  released: boolean;
  unclassified: number;
  community: boolean;
  locale: Locale;
}) {
  const t = dashboardText[locale];
  const percent = floor(breakdown?.percent);
  return (
    <div className="dashboard-track">
      <div className="dashboard-track-head">
        <h3>{title}</h3>
        {released && percent !== null && (
          <span className="dashboard-track-percent">
            <bdi dir="ltr">{percent}%</bdi>
          </span>
        )}
      </div>
      {!released ? (
        <p className="hint">{t.noRelease}</p>
      ) : !breakdown ? (
        <>
          <p className="hint">{t.notAvailable}</p>
          {unclassified > 0 && (
            <p className="hint">{unclassifiedLabel(locale, unclassified)}</p>
          )}
        </>
      ) : percent === null ? (
        <p className="hint">{t.noRequired}</p>
      ) : (
        <>
          <ProgressBar value={percent} label={`${title}: ${percent}%`} />
          <p className="hint">
            <bdi dir="ltr">
              {breakdown.completed} / {breakdown.required}
            </bdi>
            {t.required}
          </p>
          {community && (
            <Link className="dashboard-text-link" href="/community">
              {t.community}
            </Link>
          )}
        </>
      )}
    </div>
  );
}

/**
 * The weighted Full Track percent. With default weights every item counts 1,
 * so the note says that and makes no other weighting claim.
 */
export function WeightedCard({
  title,
  note,
  ratio,
  released,
  locale,
}: {
  title: string;
  note: string;
  ratio: Ratio;
  released: boolean;
  locale: Locale;
}) {
  const t = dashboardText[locale];
  const percent = floor(ratio.percent);
  return (
    <div className="dashboard-track progress-track-neutral">
      <div className="dashboard-track-head">
        <h3>{title}</h3>
        {released && percent !== null && (
          <span className="dashboard-track-percent">
            <bdi dir="ltr">{percent}%</bdi>
          </span>
        )}
      </div>
      {!released ? (
        <p className="hint">{t.noRelease}</p>
      ) : percent === null ? (
        <p className="hint">{t.noRequired}</p>
      ) : (
        <>
          <ProgressBar value={percent} label={`${title}: ${percent}%`} />
          <p className="hint">{note}</p>
        </>
      )}
    </div>
  );
}

/** A count the learner reported themselves: a number, no bar, no percent. */
export function SelfReportCard({
  title,
  note,
  count,
  released,
  locale,
}: {
  title: string;
  note: string;
  count: number;
  released: boolean;
  locale: Locale;
}) {
  const t = dashboardText[locale];
  return (
    <div className="dashboard-track progress-track-neutral">
      <div className="dashboard-track-head">
        <h3>{title}</h3>
        {released && (
          <span className="dashboard-track-percent">
            <bdi dir="ltr">{count}</bdi>
          </span>
        )}
      </div>
      <p className="hint">{released ? note : t.noRelease}</p>
    </div>
  );
}
