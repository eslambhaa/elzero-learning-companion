import Link from 'next/link';
import { Banner, Card, StatusBadge } from '@elzero/ui';
import type {
  EtaResponse,
  PlanResponse,
  ReviewQueueResponse,
  WeeklySummaryResponse,
} from '@elzero/shared';
import type { ApiResult } from './api-preferences';
import { etaLabel, fill, habitsText } from './habits-view';
import { lessonHref, localizedTitle } from './lesson-player';
import type { Locale } from './preferences';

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

// The first open course is the continue target; the rest is today's
// suggested plan. Course level only, read-only.
export function ContinueBlock({
  result,
  locale,
  returning,
}: Props<PlanResponse> & { returning: boolean }) {
  const t = habitsText[locale];
  const first = result.ok ? result.data.items[0] : undefined;
  return (
    <Card className="habits-card" aria-labelledby="habits-continue-title">
      <h2 id="habits-continue-title">{t.continueTitle}</h2>
      {returning && <p>{t.welcomeBack}</p>}
      {!result.ok ? (
        <Failed result={result} locale={locale} />
      ) : !first ? (
        <>
          <p className="hint">{t.planEmpty}</p>
          <Link className="ui-button ui-button-tonal" href="/roadmap">
            {t.goToRoadmap}
          </Link>
        </>
      ) : (
        <>
          <Link
            className="ui-button ui-button-filled"
            href={lessonHref(`${first.key}.lesson-01`)}
          >
            {fill(t.continueCta, {
              course:
                localizedTitle(
                  {
                    titleAr: first.titleAr ?? null,
                    titleEn: first.titleEn ?? null,
                  },
                  locale,
                ) || first.key,
            })}
          </Link>
          <h3>{t.planTitle}</h3>
          <ul className="habits-list">
            {result.data.items.map((item) => (
              <li key={item.key}>
                <strong>
                  {localizedTitle(
                    {
                      titleAr: item.titleAr ?? null,
                      titleEn: item.titleEn ?? null,
                    },
                    locale,
                  ) || item.key}
                </strong>
                <span>
                  {fill(t.planItem, {
                    tasks: item.tasks ?? 1,
                    minutes: item.minutes,
                  })}
                </span>
                {item.remaining !== undefined && (
                  <span className="hint">
                    {fill(t.planRemaining, { remaining: item.remaining })}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="hint">{t.planHint}</p>
        </>
      )}
    </Card>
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
      <h2 id="habits-review-title">{t.reviewTitle}</h2>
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
      <Card className="habits-card" aria-labelledby="habits-weekly-title">
        <h2 id="habits-weekly-title">{t.weeklyTitle}</h2>
        <Failed result={result} locale={locale} />
      </Card>
    );
  const week = result.data;
  const evidence = [
    ['selfReport', t.selfReport],
    ['githubUrl', t.githubUrl],
  ] as const;
  return (
    <Card className="habits-card" aria-labelledby="habits-weekly-title">
      <div className="habits-card-head">
        <h2 id="habits-weekly-title">{t.weeklyTitle}</h2>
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
              <span className="hint">{t.streakSoon}</span>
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
      <h2 id="habits-eta-title">{t.etaTitle}</h2>
      {result.ok ? (
        <p>{etaLabel(result.data, locale)}</p>
      ) : (
        <Failed result={result} locale={locale} />
      )}
    </Card>
  );
}
