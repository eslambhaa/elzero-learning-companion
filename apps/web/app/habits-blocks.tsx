import Link from 'next/link';
import { Banner, Card, StatusBadge } from '@elzero/ui';
import type {
  EtaResponse,
  ReviewQueueResponse,
  WeeklySummaryResponse,
} from '@elzero/shared';
import type { ApiResult } from './api-preferences';
import { etaLabel, fill, habitsText } from './habits-view';
import { lessonHref } from './lesson-player';
import type { Locale } from './preferences';
import { CalendarIcon, ClockIcon, RefreshIcon } from './roadmap/roadmap-icons';

type Props<T> = { result: ApiResult<T>; locale: Locale };

function Failed({
  result,
  locale,
}: {
  result: { ok: false; error: string };
  locale: Locale;
}) {
  const t = habitsText[locale];
  return result.error === 'unauthenticated' ? (
    <p className="hint">{t.signIn}</p>
  ) : (
    <Banner tone="warning">{t.error}</Banner>
  );
}

export function ReviewBlock({
  result,
  locale,
  limit,
}: Props<ReviewQueueResponse> & { limit?: number }) {
  const t = habitsText[locale];
  const items = result.ok ? result.data.items.slice(0, limit) : [];
  return (
    <Card className="habits-card" aria-labelledby="habits-review-title">
      <div className="habits-card-head">
        <div className="habits-card-title">
          <RefreshIcon />
          <h2 id="habits-review-title">{t.reviewTitle}</h2>
        </div>
      </div>
      {!result.ok ? (
        <Failed result={result} locale={locale} />
      ) : items.length === 0 ? (
        <p className="hint">{t.reviewEmpty}</p>
      ) : (
        <ul className="habits-list">
          {items.map((item) => (
            <li key={item.lessonKey}>
              <Link href={lessonHref(item.lessonKey)}>{item.title}</Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function WeeklyCard({ result, locale }: Props<WeeklySummaryResponse>) {
  const t = habitsText[locale];
  if (!result.ok)
    return (
      <Card
        className="habits-card habits-weekly"
        aria-labelledby="habits-weekly-title"
      >
        <div className="habits-card-head">
          <div className="habits-card-title">
            <CalendarIcon />
            <h2 id="habits-weekly-title">{t.weeklyTitle}</h2>
          </div>
        </div>
        <Failed result={result} locale={locale} />
      </Card>
    );
  const week = result.data;
  const evidence = [
    ['selfReport', t.selfReport],
    ['githubUrl', t.githubUrl],
  ] as const;
  return (
    <Card
      className="habits-card habits-weekly"
      aria-labelledby="habits-weekly-title"
    >
      <div className="habits-card-head">
        <div className="habits-card-title">
          <CalendarIcon />
          <h2 id="habits-weekly-title">{t.weeklyTitle}</h2>
        </div>
        <StatusBadge>{t.weeklyRange}</StatusBadge>
      </div>
      <dl className="habits-stats">
        <div>
          <dt>{t.completed}</dt>
          <dd>{week.completedItems}</dd>
        </div>
        <div>
          <dt>{t.timer}</dt>
          <dd>{fill(t.minutes, { n: week.timerMinutes })}</dd>
        </div>
        <div>
          <dt>{t.streak}</dt>
          <dd>
            {week.streak ? (
              week.streak.current
            ) : (
              <span className="hint">{t.streakUnavailable}</span>
            )}
          </dd>
        </div>
      </dl>
      <h3>{t.evidence}</h3>
      <dl className="habits-stats">
        {evidence.map(([kind, label]) => (
          <div key={kind}>
            <dt>{label}</dt>
            <dd>{week.evidence[kind] ?? 0}</dd>
          </div>
        ))}
      </dl>
      <p className="hint">{t.timerNote}</p>
    </Card>
  );
}

export function EtaCard({ result, locale }: Props<EtaResponse>) {
  const t = habitsText[locale];
  return (
    <Card className="habits-card" aria-labelledby="habits-eta-title">
      <div className="habits-card-head">
        <div className="habits-card-title">
          <ClockIcon />
          <h2 id="habits-eta-title">{t.etaTitle}</h2>
        </div>
      </div>
      {result.ok ? (
        <p>{etaLabel(result.data, locale)}</p>
      ) : (
        <Failed result={result} locale={locale} />
      )}
    </Card>
  );
}
