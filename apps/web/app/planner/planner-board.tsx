import Link from 'next/link';
import type { ReactNode } from 'react';
import { Card, StatusBadge } from '@elzero/ui';
import {
  habitsConfig,
  timeZoneSchema,
  type EtaResponse,
  type PlanResponse,
  type ReviewQueueResponse,
  type StudyTodayResponse,
  type WeeklySummaryResponse,
} from '@elzero/shared';
import type { ApiResult } from '../api-preferences';
import type { StudyResult } from '../api-client';
import { continueHref, habitsText } from '../habits-view';
import { lessonHref, localizedTitle } from '../lesson-player';
import type { Locale } from '../preferences';
import {
  BookIcon,
  CalendarIcon,
  ChartIcon,
  RefreshIcon,
} from '../roadmap/roadmap-icons';
import { CardFailed, CardHead } from '../track-cards';
import {
  daysText,
  durationText,
  flaggedDateText,
  formatNumber,
  formatPace,
  itemsText,
  lessonsText,
  minutesText,
  planItemText,
  plannerText,
  tasksText,
  weeksText,
} from './planner-copy';

// The planner page (#84b, Figma Planner frames). A server module: the page
// fetches every result and this board only renders them; the focus timer is
// the client island passed in as `timer`. Each card handles its own result,
// so one failed request never blanks another card. Nothing is simulated: no
// week grid, no countdown, no due label, no projected date, nothing verified.

type Today = StudyResult<StudyTodayResponse>;
type Eta = ApiResult<EtaResponse>;
type Plan = ApiResult<PlanResponse>;
type Review = ApiResult<ReviewQueueResponse>;
type Week = ApiResult<WeeklySummaryResponse>;

const signInHref = `/login?next=${encodeURIComponent('/planner')}`;
const planId = 'planner-plan-title';
const reviewId = 'planner-review-title';
const weekId = 'planner-week-title';
const has = (record: Record<string, number>, key: string) =>
  Object.prototype.hasOwnProperty.call(record, key);
/** True only when a valid zone is actually saved (UTC and GMT included). */
const savedZone = (timeZone: string | null) =>
  timeZone !== null && timeZoneSchema.safeParse(timeZone).success;

/** The finish estimate: weeks only, never a calendar date. */
function EtaBlock({ locale, eta }: { locale: Locale; eta: Eta }) {
  const t = plannerText[locale];
  if (!eta.ok)
    return (
      <div className="planner-eta">
        <p className="planner-eta-note">{t.etaFailed}</p>
      </div>
    );
  const data = eta.data;
  const chip = (content: ReactNode) => (
    <span className="planner-eta-chip">
      <CalendarIcon />
      <span>{content}</span>
    </span>
  );
  if (data.status === 'insufficient_data')
    return (
      <div className="planner-eta">
        {chip(t.etaNone)}
        <p className="planner-eta-note">{habitsText[locale].etaInsufficient}</p>
      </div>
    );
  if (data.weeksRemaining === 0)
    return <div className="planner-eta">{chip(t.etaDone)}</div>;
  return (
    <div className="planner-eta">
      {chip(
        <>
          {t.etaBefore}
          {weeksText(locale, data.weeksRemaining)}
          {t.etaAfter}
        </>,
      )}
      <p className="planner-eta-note">
        {t.paceBefore}
        {weeksText(locale, habitsConfig.paceWindowWeeks)}
        {t.paceMiddle}
        <bdi>{formatPace(locale, data.pacePerWeek)}</bdi>
        {t.paceAfter}
      </p>
    </div>
  );
}

/** The page header; the estimate shows only on the board. */
export function PlannerHeader({ locale, eta }: { locale: Locale; eta?: Eta }) {
  const t = plannerText[locale];
  return (
    <header className="planner-header">
      <div className="planner-header-text">
        <div className="eyebrow">
          <span aria-hidden="true" />
          {t.eyebrow}
        </div>
        <h1 className="planner-title">{t.heading}</h1>
        <p className="planner-lead">{t.lead}</p>
      </div>
      {eta && <EtaBlock locale={locale} eta={eta} />}
    </header>
  );
}

function PlanItem({
  locale,
  item,
}: {
  locale: Locale;
  item: PlanResponse['items'][number];
}) {
  const t = plannerText[locale];
  const title =
    localizedTitle(
      { titleAr: item.titleAr ?? null, titleEn: item.titleEn ?? null },
      locale,
    ) || t.untitled;
  return (
    <li className="planner-plan-item">
      <div className="planner-item-text">
        <h3>
          <bdi>{title}</bdi>
        </h3>
        <p className="hint">{planItemText(locale, item.tasks, item.minutes)}</p>
        {item.remaining !== undefined && (
          <p className="hint">
            {t.remaining}
            {itemsText(locale, item.remaining)}
          </p>
        )}
      </div>
      <Link
        className="dashboard-pill dashboard-pill-outlined"
        href={continueHref(item.key)}
      >
        {t.openCourse}
        <span className="visually-hidden">
          : <bdi>{title}</bdi>
        </span>
      </Link>
    </li>
  );
}

function PlanCard({
  locale,
  plan,
  today,
}: {
  locale: Locale;
  plan: Plan;
  today: Today;
}) {
  const t = plannerText[locale];
  const noTasks = today.ok && today.data.tasksGoal === null;
  const noMinutes = today.ok && today.data.minutesGoal === null;
  return (
    <Card
      tone="outlined"
      className="habits-card planner-plan"
      aria-labelledby={planId}
    >
      <CardHead id={planId} icon={<BookIcon />} title={t.planTitle}>
        <Link
          className="dashboard-pill dashboard-pill-outlined"
          href="/roadmap"
        >
          {habitsText[locale].goToRoadmap}
        </Link>
      </CardHead>
      {!plan.ok ? (
        <CardFailed result={plan} locale={locale} />
      ) : (
        <>
          <p className="hint">{t.planNote}</p>
          {plan.data.items.length === 0 ? (
            <p className="hint">{habitsText[locale].planEmpty}</p>
          ) : (
            <ul className="planner-plan-list">
              {plan.data.items.map((item) => (
                <PlanItem key={item.key} locale={locale} item={item} />
              ))}
            </ul>
          )}
          {noTasks && noMinutes ? (
            <p className="hint">
              {t.defaultsBefore}
              {tasksText(locale, habitsConfig.planDefaultItems)}
              {t.defaultsMiddle}
              {minutesText(locale, habitsConfig.planDefaultItemMinutes)}
              {t.defaultsAfter}
            </p>
          ) : noTasks ? (
            <p className="hint">
              {t.defaultTasksBefore}
              {tasksText(locale, habitsConfig.planDefaultItems)}
              {t.defaultTasksAfter}
            </p>
          ) : noMinutes ? (
            <p className="hint">
              {t.defaultMinutesBefore}
              {minutesText(locale, habitsConfig.planDefaultItemMinutes)}
              {t.defaultMinutesAfter}
            </p>
          ) : null}
        </>
      )}
      <p className="hint">{t.weekly}</p>
    </Card>
  );
}

function ReviewCard({
  locale,
  review,
  timeZone,
  timeZoneFailed,
}: {
  locale: Locale;
  review: Review;
  timeZone: string | null;
  timeZoneFailed: boolean;
}) {
  const t = plannerText[locale];
  const items = review.ok ? review.data.items : [];
  return (
    <Card
      tone="outlined"
      className="habits-card planner-review"
      aria-labelledby={reviewId}
    >
      <CardHead
        id={reviewId}
        icon={<RefreshIcon />}
        title={habitsText[locale].reviewTitle}
      >
        {items.length > 0 && (
          <StatusBadge tone="neutral">
            {lessonsText(locale, items.length)}
          </StatusBadge>
        )}
      </CardHead>
      {!review.ok ? (
        <CardFailed result={review} locale={locale} />
      ) : items.length === 0 ? (
        <p className="hint">{habitsText[locale].reviewEmpty}</p>
      ) : (
        <>
          <ul className="planner-review-list">
            {items.map((item) => (
              <li className="planner-review-item" key={item.lessonKey}>
                <div className="planner-item-text">
                  <h3>
                    <bdi>{item.title}</bdi>
                  </h3>
                  <p className="hint">
                    {t.flagged}
                    <time dateTime={item.updatedAt}>
                      {flaggedDateText(locale, item.updatedAt, timeZone)}
                    </time>
                  </p>
                </div>
                <Link
                  className="dashboard-pill dashboard-pill-outlined"
                  href={lessonHref(item.lessonKey)}
                >
                  {t.openLesson}
                  <span className="visually-hidden">
                    : <bdi>{item.title}</bdi>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {items.length === habitsConfig.reviewQueueLimit && (
            <p className="hint">
              {t.limitBefore}
              <bdi>{formatNumber(locale, items.length)}</bdi>
              {t.limitAfter}
            </p>
          )}
          {timeZoneFailed ? (
            <p className="hint">{t.utcUnread}</p>
          ) : (
            !savedZone(timeZone) && <p className="hint">{t.utc}</p>
          )}
        </>
      )}
    </Card>
  );
}

function WeekCard({ locale, week }: { locale: Locale; week: Week }) {
  const t = plannerText[locale];
  return (
    <Card
      tone="outlined"
      className="habits-card planner-week"
      aria-labelledby={weekId}
    >
      {/* CardHead's markup, with the day count in <bdi>. */}
      <div className="habits-card-head dashboard-card-head">
        <div className="habits-card-title">
          <ChartIcon />
          <h2 id={weekId}>
            {t.weekBefore}
            {daysText(locale, habitsConfig.weeklySummaryDays)}
          </h2>
        </div>
      </div>
      {!week.ok ? (
        <CardFailed result={week} locale={locale} />
      ) : (
        <>
          <dl className="planner-week-stats">
            <div>
              <dt>{t.focusRow}</dt>
              <dd>
                <bdi>{durationText(locale, week.data.timerMinutes)}</bdi>
              </dd>
            </div>
            {has(week.data.evidence, 'selfReport') && (
              <div>
                <dt>{t.lessonsRow}</dt>
                <dd>
                  <bdi>
                    {formatNumber(locale, week.data.evidence.selfReport!)}
                  </bdi>
                </dd>
              </div>
            )}
            {has(week.data.evidence, 'githubUrl') && (
              <div>
                <dt>{t.assignmentsRow}</dt>
                <dd>
                  <bdi>
                    {formatNumber(locale, week.data.evidence.githubUrl!)}
                  </bdi>
                </dd>
              </div>
            )}
          </dl>
          <p className="hint">{t.honesty}</p>
        </>
      )}
    </Card>
  );
}

export function PlannerBoard({
  locale,
  today,
  eta,
  plan,
  review,
  week,
  timeZone,
  timeZoneFailed = false,
  timer,
}: {
  locale: Locale;
  today: Today;
  eta: Eta;
  plan: Plan;
  review: Review;
  week: Week;
  /** The saved zone, or null when none is saved or the read failed. */
  timeZone: string | null;
  /** True when the saved preferences could not be read. */
  timeZoneFailed?: boolean;
  timer: ReactNode;
}) {
  return (
    <section className="page-content planner-page">
      <PlannerHeader locale={locale} eta={eta} />
      <div className="planner-layout">
        <div className="planner-main">
          {timer}
          <PlanCard locale={locale} plan={plan} today={today} />
        </div>
        <div className="planner-side">
          <ReviewCard
            locale={locale}
            review={review}
            timeZone={timeZone}
            timeZoneFailed={timeZoneFailed}
          />
          <WeekCard locale={locale} week={week} />
        </div>
      </div>
    </section>
  );
}

export function PlannerSignedOut({ locale }: { locale: Locale }) {
  const t = plannerText[locale];
  return (
    <section className="page-content planner-page">
      <PlannerHeader locale={locale} />
      <div className="planner-signed-out">
        <p>{t.signedOut}</p>
        <Link
          className="dashboard-pill dashboard-pill-filled"
          href={signInHref}
        >
          {t.signIn}
        </Link>
      </div>
    </section>
  );
}
