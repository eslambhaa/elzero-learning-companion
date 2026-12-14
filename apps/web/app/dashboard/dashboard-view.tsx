import Link from 'next/link';
import type { ReactNode } from 'react';
import { Card, ProgressBar, ProgressRing, StatusBadge } from '@elzero/ui';
import {
  communityConfig,
  type ChallengesResponse,
  type PlanResponse,
  type ProgressResponse,
  type ReviewQueueResponse,
  type StudyTodayResponse,
  type WeeklySummaryResponse,
} from '@elzero/shared';
import type { StudyResult } from '../api-client';
import type { ApiResult } from '../api-preferences';
import { WeeklyCard } from '../habits-blocks';
import { continueHref, fill, habitsText, nextUpOrder } from '../habits-view';
import { lessonHref, localizedTitle } from '../lesson-player';
import { MilestoneCelebration } from '../milestone-celebration';
import {
  plannerNoPlanText,
  plannerStatus,
  plannerStatusText,
  plannerStatusTone,
} from '../planner-timer';
import type { Locale } from '../preferences';
import {
  BoltIcon,
  BookIcon,
  ChartIcon,
  ClockIcon,
  FlameIcon,
  InfoIcon,
  ListIcon,
  PlayIcon,
  RefreshIcon,
  StageTile,
  TargetIcon,
} from '../roadmap/roadmap-icons';
import { CardFailed, CardHead, TrackCard } from '../track-cards';
import {
  challengeDescription,
  challengeLastDay,
  challengeTitle,
  dashboardText,
  heroLineLabel,
  minutesParts,
  streakLabel,
} from './dashboard-copy';
import { ReleaseHistoryDialog } from './release-history';

// The student dashboard (#82a, Figma Dashboard frames). A server module: the
// page fetches every result and resolves the hero's stage on the server, and
// this view only renders them. Each card handles its own result, so one
// failed request never blanks another card. The dashboard makes no writes.

type Text = (typeof dashboardText)['en'];
type Hero = { stageKnown: boolean; firstLessonKey: string | null };
type PlanItem = PlanResponse['items'][number];

// Review rows shown here; the full list is on Progress.
const reviewOnDashboard = 3;
const signInHref = '/login?next=/dashboard';

const courseTitle = (item: PlanItem, locale: Locale) =>
  localizedTitle(
    { titleAr: item.titleAr ?? null, titleEn: item.titleEn ?? null },
    locale,
  ) || item.key;

function Header({ locale, returning }: { locale: Locale; returning: boolean }) {
  const t = dashboardText[locale];
  return (
    <header className="dashboard-header">
      <div className="eyebrow">
        <span aria-hidden="true" />
        {t.eyebrow}
      </div>
      <h1>{returning ? t.greetingBack : t.greeting}</h1>
    </header>
  );
}

/** The dashboard header with the generic greeting (loading and signed out). */
export function DashboardHeader({ locale }: { locale: Locale }) {
  return <Header locale={locale} returning={false} />;
}

function ReleaseBanner({
  progress,
  locale,
}: {
  progress: ApiResult<ProgressResponse>;
  locale: Locale;
}) {
  const t = dashboardText[locale];
  const version = progress.ok ? progress.data.version : undefined;
  return (
    <div className="dashboard-release">
      <InfoIcon />
      <p className="dashboard-release-text">
        {!progress.ok ? (
          t.releaseError
        ) : version ? (
          <>
            {t.releaseLead} <bdi>{version.label}</bdi>. {t.releaseNote}
          </>
        ) : (
          t.releaseNone
        )}
      </p>
      <ReleaseHistoryDialog locale={locale} />
    </div>
  );
}

function ContinueHero({
  plan,
  progress,
  hero,
  returning,
  locale,
}: {
  plan: ApiResult<PlanResponse>;
  progress: ApiResult<ProgressResponse>;
  hero: Hero;
  returning: boolean;
  locale: Locale;
}) {
  const t = dashboardText[locale];
  const h = habitsText[locale];
  const titleId = 'dashboard-hero-title';
  const roadmap = (
    <Link className="dashboard-pill dashboard-pill-primary" href="/roadmap">
      {t.openRoadmap}
    </Link>
  );
  if (!plan.ok)
    return plan.error === 'unauthenticated' ? (
      <section className="dashboard-hero" aria-labelledby={titleId}>
        <h2 id={titleId}>{h.continueTitle}</h2>
        <p>{h.signIn}</p>
        <div className="dashboard-hero-actions">
          <Link
            className="dashboard-pill dashboard-pill-primary"
            href={signInHref}
          >
            {t.signInAction}
          </Link>
        </div>
      </section>
    ) : (
      <section className="dashboard-hero is-muted" aria-labelledby={titleId}>
        <h2 id={titleId}>{h.continueTitle}</h2>
        <p role="status">{h.error}</p>
        <div className="dashboard-hero-actions">{roadmap}</div>
      </section>
    );
  const first = plan.data.items[0];
  if (!first)
    return (
      <section className="dashboard-hero" aria-labelledby={titleId}>
        <h2 id={titleId}>{t.heroEmpty}</h2>
        <p>{h.planEmpty}</p>
        <div className="dashboard-hero-actions">{roadmap}</div>
      </section>
    );
  const title = courseTitle(first, locale);
  const isNew = progress.ok && progress.data.completion.full.completed === 0;
  const version = progress.ok ? progress.data.version : null;
  const startLesson = isNew ? hero.firstLessonKey : null;
  return (
    <section className="dashboard-hero" aria-labelledby={titleId}>
      <div className="dashboard-hero-meta">
        <span className="dashboard-hero-chip">
          {isNew ? t.heroChipNew : t.heroChip} • <bdi>{title}</bdi>
        </span>
        {version && (
          <span className="dashboard-hero-track">
            {t.heroTrack} <bdi>{version.label}</bdi>
          </span>
        )}
      </div>
      <div className="dashboard-hero-title">
        {hero.stageKnown && (
          <StageTile stageKey={first.key} className="dashboard-hero-tile" />
        )}
        <h2 id={titleId}>
          <bdi>{title}</bdi>
        </h2>
      </div>
      <p>
        {heroLineLabel(locale, first.tasks ?? 1, first.minutes)}
        {first.remaining !== undefined &&
          fill(t.heroRemaining, { remaining: first.remaining })}
      </p>
      {returning && <p>{h.welcomeBack}</p>}
      <div className="dashboard-hero-actions">
        <Link
          className="dashboard-pill dashboard-pill-primary"
          href={continueHref(first.key)}
        >
          <PlayIcon />
          {t.openStage}
        </Link>
        {startLesson ? (
          <Link
            className="dashboard-pill dashboard-pill-ghost"
            href={lessonHref(startLesson)}
          >
            {t.startFirstLesson}
          </Link>
        ) : (
          <Link className="dashboard-pill dashboard-pill-ghost" href="/roadmap">
            {t.openRoadmap}
          </Link>
        )}
      </div>
      <p className="dashboard-hero-hint">{t.heroHint}</p>
    </section>
  );
}

function GoalBlock({
  value,
  goal,
  label,
  alone,
  t,
}: {
  value: number;
  goal: number | null;
  label: string;
  alone: { count: number | null; word?: string };
  t: Text;
}) {
  // Only the number is isolated, so an Arabic word keeps the page direction
  // and reads after the number ("20 دقيقة").
  return (
    <div className="dashboard-goal-block">
      {goal === null ? (
        <p className="dashboard-goal-value">
          {alone.count !== null && <bdi>{alone.count}</bdi>}
          {alone.count !== null && alone.word && ' '}
          {alone.word}
        </p>
      ) : (
        <ProgressRing
          value={goal > 0 ? Math.min(100, (value * 100) / goal) : 100}
          label={label}
          size={78}
          text={`${value}/${goal}`}
          valueText={fill(t.goalOf, { value, goal })}
        />
      )}
      <p className="dashboard-goal-label">{label}</p>
      {goal === null && <p className="hint">{t.noGoal}</p>}
    </div>
  );
}

function GoalCard({
  today,
  week,
  locale,
}: {
  today: StudyResult<StudyTodayResponse>;
  week: ApiResult<WeeklySummaryResponse>;
  locale: Locale;
}) {
  const t = dashboardText[locale];
  const h = habitsText[locale];
  const id = 'dashboard-goal-title';
  const data = today.ok ? today.data : null;
  // The chip shows only when both goals are set.
  const status =
    data && data.minutesGoal !== null && data.tasksGoal !== null
      ? plannerStatus({
          paused: data.session?.state === 'paused',
          minutes: data.minutes,
          minutesGoal: data.minutesGoal,
          tasks: data.tasks,
          tasksGoal: data.tasksGoal,
          dayFraction: data.dayFraction,
        })
      : null;
  const streak = week.ok ? week.data.streak : undefined;
  return (
    <Card className="habits-card dashboard-goal" aria-labelledby={id}>
      <CardHead id={id} icon={<TargetIcon />} title={t.goalTitle}>
        {status && (
          <StatusBadge tone={plannerStatusTone[status]}>
            {plannerStatusText[locale][status]}
          </StatusBadge>
        )}
      </CardHead>
      {!today.ok ? (
        <CardFailed result={today} locale={locale} />
      ) : today.data.minutesGoal === null && today.data.tasksGoal === null ? (
        <div className="dashboard-goal-empty">
          <p className="hint">{plannerNoPlanText[locale]}</p>
          <Link className="dashboard-text-link" href="/onboarding">
            {t.setGoal}
          </Link>
        </div>
      ) : (
        <div className="dashboard-goal-blocks">
          <GoalBlock
            value={today.data.minutes}
            goal={today.data.minutesGoal}
            label={t.goalMinutes}
            alone={minutesParts(locale, today.data.minutes)}
            t={t}
          />
          <GoalBlock
            value={today.data.tasks}
            goal={today.data.tasksGoal}
            label={t.goalTasks}
            alone={{ count: today.data.tasks }}
            t={t}
          />
        </div>
      )}
      <div className="dashboard-goal-foot">
        {week.ok && (
          <p className="dashboard-streak">
            <FlameIcon />
            {streak ? streakLabel(locale, streak.current) : h.streakSoon}
          </p>
        )}
        <Link
          className="dashboard-pill dashboard-pill-outlined"
          href="/planner"
        >
          <ClockIcon />
          {t.openPlanner}
        </Link>
      </div>
      <p className="hint">{h.timerNote}</p>
    </Card>
  );
}

function ProgressCard({
  progress,
  locale,
}: {
  progress: ApiResult<ProgressResponse>;
  locale: Locale;
}) {
  const t = dashboardText[locale];
  const id = 'dashboard-progress-title';
  return (
    <Card className="habits-card dashboard-progress" aria-labelledby={id}>
      <CardHead id={id} icon={<ChartIcon />} title={t.progressTitle}>
        <Link
          className="dashboard-pill dashboard-pill-outlined"
          href="/progress"
        >
          {t.progressDetails}
        </Link>
      </CardHead>
      <p className="hint">{t.progressSubtitle}</p>
      {!progress.ok ? (
        <CardFailed result={progress} locale={locale} />
      ) : (
        <div className="dashboard-tracks">
          <TrackCard
            title={t.coreTitle}
            breakdown={progress.data.completion.core}
            released={progress.data.version !== null}
            unclassified={progress.data.unclassifiedStageCount}
            community={false}
            locale={locale}
          />
          <TrackCard
            title={t.fullTitle}
            breakdown={progress.data.completion.full}
            released={progress.data.version !== null}
            unclassified={0}
            community={
              progress.data.completion.full.percent !== null &&
              progress.data.completion.full.percent >=
                communityConfig.joinThresholdPct
            }
            locale={locale}
          />
        </div>
      )}
    </Card>
  );
}

type Challenge = ChallengesResponse['challenges'][number];

/** The weekly challenges the dashboard shows, in API order. */
const weeklyChallenges = (challenges: ApiResult<ChallengesResponse>) =>
  challenges.ok
    ? challenges.data.challenges.filter((item) => item.kind === 'weekly')
    : [];

function ChallengeItem({
  item,
  timeZone,
  locale,
}: {
  item: Challenge;
  timeZone: string | null;
  locale: Locale;
}) {
  const t = dashboardText[locale];
  const description = challengeDescription(locale, item.key, item.target);
  const numbers = `${item.progress} / ${item.target}`;
  return (
    <li className="dashboard-challenge-item">
      <div className="dashboard-challenge-head">
        <h3>{challengeTitle(locale, item.key)}</h3>
        <StatusBadge tone="info">
          <bdi dir="ltr">{`+${item.xp} XP`}</bdi> {t.challengeChip}
        </StatusBadge>
      </div>
      {description && <p className="hint">{description}</p>}
      <div className="dashboard-challenge-progress">
        <span>{t.challengeProgress}</span>
        <span className="dashboard-challenge-numbers">
          <bdi dir="ltr">{numbers}</bdi>
          {item.completed && (
            <StatusBadge tone="success">{t.challengeCompleted}</StatusBadge>
          )}
        </span>
      </div>
      <ProgressBar
        value={Math.min(100, (item.progress * 100) / item.target)}
        label={fill(t.challengeProgressOf, {
          progress: item.progress,
          target: item.target,
        })}
      />
      <p className="hint">
        {challengeLastDay(locale, item.periodEnd, timeZone)}
      </p>
    </li>
  );
}

// Read-only (#82c): what GET /v1/challenges returns, weekly only. Hidden when
// there is no weekly challenge; a failed request shows the usual hint or
// banner. The card has no link or button and never says XP was earned.
function ChallengeCard({
  challenges,
  timeZone,
  locale,
}: {
  challenges: ApiResult<ChallengesResponse>;
  timeZone: string | null;
  locale: Locale;
}) {
  const t = dashboardText[locale];
  const id = 'dashboard-challenge-title';
  const items = weeklyChallenges(challenges);
  if (challenges.ok && !items.length) return null;
  return (
    <Card className="habits-card dashboard-challenge" aria-labelledby={id}>
      <CardHead id={id} icon={<BoltIcon />} title={t.challengeTitle} />
      {!challenges.ok ? (
        <CardFailed result={challenges} locale={locale} />
      ) : (
        <ul className="dashboard-challenge-list">
          {items.map((item) => (
            <ChallengeItem
              key={`${item.key}-${item.version}`}
              item={item}
              timeZone={timeZone}
              locale={locale}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}

function NextRow({
  icon,
  title,
  meta,
  action,
  href,
}: {
  icon: ReactNode;
  title: string;
  meta: string;
  action: string;
  href: string;
}) {
  return (
    <li className="dashboard-next-row">
      {icon}
      <span className="dashboard-next-text">
        <bdi className="dashboard-next-title">{title}</bdi>
        <span className="hint">{meta}</span>
      </span>
      <Link className="dashboard-pill dashboard-pill-outlined" href={href}>
        {action}
        <span className="visually-hidden">: {title}</span>
      </Link>
    </li>
  );
}

/** The review date in the learner's saved time zone, else UTC. */
function reviewDate(iso: string, locale: Locale, timeZone: string | null) {
  const tag = locale === 'ar' ? 'ar-EG' : 'en';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(tag, {
      dateStyle: 'medium',
      timeZone: timeZone ?? 'UTC',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat(tag, {
      dateStyle: 'medium',
      timeZone: 'UTC',
    }).format(date);
  }
}

function NextUpCard({
  plan,
  review,
  returning,
  timeZone,
  locale,
}: {
  plan: ApiResult<PlanResponse>;
  review: ApiResult<ReviewQueueResponse>;
  returning: boolean;
  timeZone: string | null;
  locale: Locale;
}) {
  const t = dashboardText[locale];
  const h = habitsText[locale];
  const id = 'dashboard-next-title';
  const reviewRows = review.ok
    ? review.data.items.slice(0, reviewOnDashboard).map((item) => (
        <NextRow
          key={`review-${item.lessonKey}`}
          icon={<RefreshIcon />}
          title={item.title}
          meta={fill(t.flagged, {
            date: reviewDate(item.updatedAt, locale, timeZone),
          })}
          action={t.review}
          href={lessonHref(item.lessonKey)}
        />
      ))
    : [];
  const planRows = plan.ok
    ? plan.data.items.slice(1).map((item) => (
        <NextRow
          key={`plan-${item.key}`}
          icon={<BookIcon />}
          title={courseTitle(item, locale)}
          meta={
            fill(h.planItem, {
              tasks: item.tasks ?? 1,
              minutes: item.minutes,
            }) +
            (item.remaining === undefined
              ? ''
              : ` • ${fill(h.planRemaining, { remaining: item.remaining })}`)
          }
          action={t.open}
          href={continueHref(item.key)}
        />
      ))
    : [];
  const source = {
    review: review.ok ? reviewRows : t.reviewFailed,
    plan: plan.ok ? planRows : t.planFailed,
  };
  const empty = review.ok && plan.ok && !reviewRows.length && !planRows.length;
  return (
    <Card className="habits-card dashboard-next" aria-labelledby={id}>
      <CardHead id={id} icon={<ListIcon />} title={t.nextTitle}>
        <Link
          className="dashboard-pill dashboard-pill-outlined"
          href="/roadmap"
        >
          {t.openRoadmap}
        </Link>
      </CardHead>
      {empty ? (
        <p className="hint">{h.reviewEmpty}</p>
      ) : (
        nextUpOrder({ returning }).map((key) => {
          const part = source[key];
          if (typeof part === 'string')
            return (
              <p key={key} className="hint">
                {part}
              </p>
            );
          return part.length ? (
            <ul key={key} className="dashboard-next-list">
              {part}
            </ul>
          ) : null;
        })
      )}
    </Card>
  );
}

export function DashboardView({
  locale,
  plan,
  review,
  week,
  progress,
  today,
  challenges,
  timeZone,
  hero,
  notifications,
}: {
  locale: Locale;
  plan: ApiResult<PlanResponse>;
  review: ApiResult<ReviewQueueResponse>;
  week: ApiResult<WeeklySummaryResponse>;
  progress: ApiResult<ProgressResponse>;
  today: StudyResult<StudyTodayResponse>;
  challenges: ApiResult<ChallengesResponse>;
  timeZone: string | null;
  hero: Hero;
  notifications: ReactNode;
}) {
  const returning = week.ok && week.data.returning === true;
  const hasChallenge =
    !challenges.ok || weeklyChallenges(challenges).length > 0;
  return (
    <section className="page-content dashboard-page">
      <Header locale={locale} returning={returning} />
      <ReleaseBanner progress={progress} locale={locale} />
      <MilestoneCelebration
        percent={progress.ok ? progress.data.completion.full.percent : null}
        curriculum={progress.ok ? (progress.data.version?.label ?? null) : null}
        locale={locale}
      />
      <div
        className={
          hasChallenge ? 'dashboard-grid has-challenge' : 'dashboard-grid'
        }
      >
        <ContinueHero
          plan={plan}
          progress={progress}
          hero={hero}
          returning={returning}
          locale={locale}
        />
        <GoalCard today={today} week={week} locale={locale} />
        <ProgressCard progress={progress} locale={locale} />
        <ChallengeCard
          challenges={challenges}
          timeZone={timeZone}
          locale={locale}
        />
        <NextUpCard
          plan={plan}
          review={review}
          returning={returning}
          timeZone={timeZone}
          locale={locale}
        />
        <WeeklyCard result={week} locale={locale} />
        {notifications}
      </div>
    </section>
  );
}

export function DashboardSignedOut({ locale }: { locale: Locale }) {
  const t = dashboardText[locale];
  return (
    <section className="page-content dashboard-page">
      <Header locale={locale} returning={false} />
      <div className="dashboard-signed-out">
        <p>{habitsText[locale].signIn}</p>
        <Link
          className="dashboard-pill dashboard-pill-filled"
          href={signInHref}
        >
          {t.signInAction}
        </Link>
      </div>
    </section>
  );
}
