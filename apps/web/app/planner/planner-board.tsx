import Link from 'next/link';
import type { ReactNode } from 'react';
import { AppIcon, Card, StatusBadge } from '@elzero/ui';
import {
  habitsConfig,
  streakConfig,
  timeZoneSchema,
  type EtaResponse,
  type PlanResponse,
  type PlannerDay,
  type ReviewScheduleResponse,
  type StudyTodayResponse,
  type WeekResponse,
  type WeeklySummaryResponse,
} from '@elzero/shared';
import type { ApiResult } from '../api-preferences';
import type { StudyResult } from '../api-client';
import { continueHref, habitsText } from '../habits-view';
import { lessonHref, localizedTitle } from '../lesson-player';
import { PartialBanner } from '../partial-banner';
import type { Locale } from '../preferences';
import {
  BookIcon,
  CalendarIcon,
  ChartIcon,
  ClockIcon,
  RefreshIcon,
} from '../roadmap/roadmap-icons';
import { CardFailed, CardHead } from '../track-cards';
import {
  carriedText,
  dayMinutesText,
  dayNumberText,
  daysText,
  doneText,
  dueText,
  durationText,
  formatNumber,
  formatPace,
  graceText,
  itemsText,
  lessonsText,
  minutesText,
  planItemText,
  plannedText,
  plannerText,
  reviewStepText,
  stepsText,
  tasksText,
  weekdayText,
  weeksText,
} from './planner-copy';
import { ReviewActions, ReviewNotices } from './review-actions';
import { WeekPlanForm } from './week-plan-form';

// The planner page (#84b, Figma Planner frames). A server module: the page
// fetches every result and this board only renders them; the focus timer is
// the client island passed in as `timer`. Each card handles its own result,
// so one failed request never blanks another card. Nothing is simulated: the
// week plan (#84c) shows the API's own days and carry-over, the review list
// the API's own due dates; no countdown, no projected date, nothing verified.
// The week plan form and the review actions are client islands that write
// through ./actions only.

type Today = StudyResult<StudyTodayResponse>;
type Eta = ApiResult<EtaResponse>;
type Plan = ApiResult<PlanResponse>;
type Review = ApiResult<ReviewScheduleResponse>;
type Week = ApiResult<WeeklySummaryResponse>;
type WeekPlan = ApiResult<WeekResponse>;

const signInHref = `/login?next=${encodeURIComponent('/planner')}`;
const planId = 'planner-plan-title';
const reviewId = 'planner-review-title';
const weekId = 'planner-week-title';
const weekPlanId = 'planner-week-plan-title';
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
    </Card>
  );
}

function ReviewItem({
  locale,
  item,
  today,
  index,
}: {
  locale: Locale;
  item: ReviewScheduleResponse['items'][number];
  today: string;
  index: number;
}) {
  const t = plannerText[locale];
  const due = dueText(locale, today, item.dueOn);
  return (
    <li className="planner-review-item">
      <div className="planner-item-text">
        <h3>
          <bdi>{item.title}</bdi>
        </h3>
        <p className="planner-review-due">
          <StatusBadge tone={due.tone}>{due.text}</StatusBadge>
        </p>
        {item.step > 0 && (
          <p className="hint">{reviewStepText(locale, item.step)}</p>
        )}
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
      <ReviewActions
        locale={locale}
        lessonKey={item.lessonKey}
        title={item.title}
        step={item.step}
        dueOn={item.dueOn}
        today={today}
        index={index}
      />
    </li>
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
      <CardHead id={reviewId} icon={<RefreshIcon />} title={t.reviewTitle}>
        {items.length > 0 && (
          <StatusBadge tone="neutral">
            {lessonsText(locale, items.length)}
          </StatusBadge>
        )}
      </CardHead>
      <ReviewNotices locale={locale}>
        {!review.ok ? (
          <CardFailed result={review} locale={locale} />
        ) : items.length === 0 ? (
          <p className="hint">{habitsText[locale].reviewEmpty}</p>
        ) : (
          <>
            <ul className="planner-review-list">
              {items.map((item, index) => (
                <ReviewItem
                  key={item.lessonKey}
                  locale={locale}
                  item={item}
                  today={review.data.today}
                  index={index}
                />
              ))}
            </ul>
            <p className="hint">{stepsText(locale)}</p>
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
      </ReviewNotices>
    </Card>
  );
}

/** One day of the week plan (A23). Icons are decorative; text carries it. */
function DayTile({
  locale,
  day,
  today,
  noPlan,
}: {
  locale: Locale;
  day: PlannerDay;
  today: string;
  noPlan: boolean;
}) {
  const t = plannerText[locale];
  const isToday = day.date === today;
  const future = day.date > today;
  const planned = day.plannedMinutes;
  const suggested = day.suggestedMinutes;
  const target = isToday || future ? (suggested ?? planned) : planned;
  const carried =
    planned !== null && suggested !== null && suggested > planned
      ? suggested - planned
      : 0;
  return (
    <li
      className={isToday ? 'planner-day planner-day-today' : 'planner-day'}
      aria-current={isToday ? 'date' : undefined}
    >
      <div className="planner-day-head">
        <p className="planner-day-name">
          {weekdayText(locale, day.date, 'short')}{' '}
          <bdi>{dayNumberText(locale, day.date)}</bdi>
        </p>
        {isToday && <span className="planner-day-tag">{t.todayTag}</span>}
      </div>
      {!noPlan && (
        <>
          <p className="planner-day-minutes">
            {future
              ? target === null
                ? t.noPlanDay
                : plannedText(locale, target)
              : dayMinutesText(locale, day.focusMinutes, target)}
          </p>
          {carried > 0 && (
            <p className="planner-day-carry">{carriedText(locale, carried)}</p>
          )}
        </>
      )}
      {!future && (
        <p className="planner-day-done">
          {doneText(locale, day.completedItems)}
        </p>
      )}
      {day.streak === 'counted' && (
        <p className="planner-day-streak">
          <AppIcon name="check" size={16} />
          <span className="visually-hidden">{t.counted}</span>
        </p>
      )}
      {day.streak === 'grace' && (
        <p className="planner-day-streak">
          <ClockIcon />
          <span>{graceText(locale, streakConfig.graceHours)}</span>
        </p>
      )}
    </li>
  );
}

/** The week plan card (A22 to A24), under the timer in the main column. */
function WeekPlanCard({
  locale,
  weekPlan,
}: {
  locale: Locale;
  weekPlan: WeekPlan;
}) {
  const t = plannerText[locale];
  if (!weekPlan.ok)
    return (
      <Card
        tone="outlined"
        className="habits-card planner-week-plan"
        aria-labelledby={weekPlanId}
      >
        <CardHead
          id={weekPlanId}
          icon={<CalendarIcon />}
          title={t.weekPlanTitle}
        />
        <CardFailed result={weekPlan} locale={locale} />
      </Card>
    );
  const data = weekPlan.data;
  const noPlan = data.plan === 'none';
  return (
    <Card
      tone="outlined"
      className="habits-card planner-week-plan"
      aria-labelledby={weekPlanId}
    >
      <WeekPlanForm
        locale={locale}
        titleId={weekPlanId}
        icon={<CalendarIcon />}
        week={data}
      >
        <ol className="planner-days">
          {data.days.map((day) => (
            <DayTile
              key={day.date}
              locale={locale}
              day={day}
              today={data.today}
              noPlan={noPlan}
            />
          ))}
        </ol>
        <p className="hint">{t.weekNote}</p>
        {data.plan === 'daily_goal' && (
          <p className="hint">{t.dailyGoalNote}</p>
        )}
        {noPlan && <p className="hint">{t.nonePrompt}</p>}
      </WeekPlanForm>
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
  weekPlan,
  timeZone,
  timeZoneFailed = false,
  timer,
  retry = false,
}: {
  locale: Locale;
  today: Today;
  eta: Eta;
  plan: Plan;
  review: Review;
  week: Week;
  /** The week plan and its days (#84c). */
  weekPlan: WeekPlan;
  /** The saved zone, or null when none is saved or the read failed. */
  timeZone: string | null;
  /** True when the saved preferences could not be read. */
  timeZoneFailed?: boolean;
  timer: ReactNode;
  /** Some cards failed while the server answered others (183c). */
  retry?: boolean;
}) {
  return (
    <section className="page-content planner-page">
      <PlannerHeader locale={locale} eta={eta} />
      {retry ? <PartialBanner locale={locale} /> : null}
      <div className="planner-layout">
        <div className="planner-main">
          {timer}
          <WeekPlanCard locale={locale} weekPlan={weekPlan} />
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
