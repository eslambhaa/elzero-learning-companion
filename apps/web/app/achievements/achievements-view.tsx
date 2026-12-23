import Link from 'next/link';
import type { ReactNode } from 'react';
import { AppIcon, Card, StatusBadge } from '@elzero/ui';
import {
  resolveTimeZone,
  streakConfig,
  timeZoneSchema,
  type MilestonesResponse,
  type RewardsResponse,
  type StreakResponse,
} from '@elzero/shared';
import type { ApiResult } from '../api-preferences';
import { PartialBanner } from '../partial-banner';
import type { Locale } from '../preferences';
import {
  BookIcon,
  BoltIcon,
  FlameIcon,
  InfoIcon,
} from '../roadmap/roadmap-icons';
import { CardFailed, CardHead } from '../track-cards';
import {
  achievementsText,
  badgeName,
  calendarDateText,
  daysText,
  earnedCountText,
  fixedBadges,
  type FixedBadge,
  formatNumber,
  ledgerEventText,
  ledgerMomentText,
  milestoneDescription,
  milestoneName,
  parseBadges,
  recordedDateText,
  stageBadgeName,
  streakBadgeName,
  xpText,
} from './achievements-copy';

// The achievements page (#84a, Figma Achievements frames). A server module:
// the page fetches the rewards, streak and milestones results and the plain
// stage names, and this view only renders them. Each card handles its own
// result, so one failed request never blanks another card. Nothing here is
// simulated: milestone badges (#84c) show the server's own first-recorded
// date, the 7-day badge only the server's verdict; no catalog total, no XP
// for them, no raw code.

type Rewards = ApiResult<RewardsResponse>;
type Streak = ApiResult<StreakResponse>;
type Milestones = ApiResult<MilestonesResponse>;
type LedgerRow = RewardsResponse['ledger'][number];

const signInHref = `/login?next=${encodeURIComponent('/achievements')}`;
const badgesId = 'achievements-badges-title';
const ledgerId = 'achievements-ledger-title';
const streakId = 'achievements-streak-title';
const noteId = 'achievements-note-title';

function LevelBlock({
  locale,
  data,
}: {
  locale: Locale;
  data: RewardsResponse;
}) {
  const t = achievementsText[locale];
  const balance = <bdi>{formatNumber(locale, data.balance)}</bdi>;
  const level = <bdi>{formatNumber(locale, data.level)}</bdi>;
  return (
    <div className="achievements-level">
      <span className="achievements-level-chip">
        <BoltIcon />
        <span>
          {locale === 'en' ? (
            <>
              {balance}
              {` XP · ${t.levelWord} `}
              {level}
            </>
          ) : (
            <>
              {`${t.levelWord} `}
              {level}
              {' · '}
              {balance}
              {' XP'}
            </>
          )}
        </span>
      </span>
      <p className="achievements-level-next">
        {data.nextLevelAt === null ? (
          t.highestLevel
        ) : (
          <>
            {t.nextLevelBefore}
            <bdi>{formatNumber(locale, data.nextLevelAt)}</bdi>
            {t.nextLevelAfter}
          </>
        )}
      </p>
    </div>
  );
}

/** The page header; the level block shows only with a rewards result. */
export function AchievementsHeader({
  locale,
  rewards,
}: {
  locale: Locale;
  rewards?: Rewards;
}) {
  const t = achievementsText[locale];
  return (
    <header className="achievements-header">
      <div className="achievements-header-text">
        <div className="eyebrow">
          <span aria-hidden="true" />
          {t.eyebrow}
        </div>
        <h1 className="achievements-title">{t.heading}</h1>
        <p className="achievements-lead">{t.lead}</p>
      </div>
      {rewards?.ok && <LevelBlock locale={locale} data={rewards.data} />}
    </header>
  );
}

function BadgeTile({
  locale,
  name,
  description,
  earned,
  earnedText,
}: {
  locale: Locale;
  name: ReactNode;
  description: ReactNode;
  earned: boolean;
  /** The earned chip's text; "Earned" when not given. */
  earnedText?: ReactNode;
}) {
  const t = achievementsText[locale];
  return (
    <li
      className={
        earned
          ? 'achievements-badge'
          : 'achievements-badge achievements-badge-locked'
      }
    >
      <span className="achievements-badge-icon" aria-hidden="true">
        <AppIcon name="achievements" size={22} />
      </span>
      <h3>{name}</h3>
      <p className="achievements-badge-description">{description}</p>
      {earned ? (
        <StatusBadge tone="success">{earnedText ?? t.earned}</StatusBadge>
      ) : (
        <StatusBadge tone="neutral">
          <AppIcon name="lock" size={14} />
          {t.notEarned}
        </StatusBadge>
      )}
    </li>
  );
}

/** The milestone and 7-day streak tiles (#84c), after the fixed kinds. */
function MilestoneTiles({
  locale,
  data,
  timeZone,
}: {
  locale: Locale;
  data: MilestonesResponse;
  timeZone: string | null;
}) {
  const t = achievementsText[locale];
  return (
    <>
      {data.milestones.map(({ threshold, recordedAt }) => (
        <BadgeTile
          key={`milestone-${threshold}`}
          locale={locale}
          name={milestoneName(locale, threshold)}
          description={milestoneDescription(locale, threshold)}
          earned={recordedAt !== null}
          earnedText={
            recordedAt !== null && (
              <>
                {t.recordedBefore}
                <time dateTime={recordedAt}>
                  {recordedDateText(locale, recordedAt, timeZone)}
                </time>
              </>
            )
          }
        />
      ))}
      {data.streak && (
        <BadgeTile
          locale={locale}
          name={streakBadgeName(locale, data.streak.days)}
          description={t.streakBadgeDescription}
          earned={data.streak.earned}
        />
      )}
    </>
  );
}

/** How many milestone and streak badges are earned. */
const milestonesEarned = (milestones: Milestones) =>
  milestones.ok
    ? milestones.data.milestones.filter((m) => m.recordedAt !== null).length +
      (milestones.data.streak?.earned ? 1 : 0)
    : 0;

function BadgeGrid({
  locale,
  badges,
  stageNames,
  milestones,
  timeZone,
}: {
  locale: Locale;
  badges: { fixed: Set<FixedBadge>; stages: string[] };
  stageNames: Record<string, string>;
  milestones: Milestones;
  timeZone: string | null;
}) {
  const t = achievementsText[locale];
  return (
    <ul className="achievements-badge-grid">
      {fixedBadges.map((kind) => (
        <BadgeTile
          key={kind}
          locale={locale}
          name={badgeName(locale, kind)}
          description={t.descriptions[kind]}
          earned={badges.fixed.has(kind)}
        />
      ))}
      {milestones.ok && (
        <MilestoneTiles
          locale={locale}
          data={milestones.data}
          timeZone={timeZone}
        />
      )}
      {badges.stages.map((key) => (
        <BadgeTile
          key={`stage-${key}`}
          locale={locale}
          name={stageBadgeName(
            locale,
            Object.prototype.hasOwnProperty.call(stageNames, key)
              ? stageNames[key]
              : undefined,
          )}
          description={t.descriptions.stage_complete}
          earned
        />
      ))}
    </ul>
  );
}

function BadgesCard({
  locale,
  rewards,
  stageNames,
  milestones,
  timeZone,
}: {
  locale: Locale;
  rewards: Rewards;
  stageNames: Record<string, string>;
  milestones: Milestones;
  timeZone: string | null;
}) {
  const t = achievementsText[locale];
  const badges = rewards.ok ? parseBadges(rewards.data.badges) : null;
  return (
    <Card
      tone="outlined"
      className="habits-card achievements-badges"
      aria-labelledby={badgesId}
    >
      <CardHead
        id={badgesId}
        icon={<AppIcon name="achievements" size={18} />}
        title={t.badgesTitle}
      >
        {badges && (
          <span className="achievements-badge-count">
            {earnedCountText(
              locale,
              badges.fixed.size +
                badges.stages.length +
                milestonesEarned(milestones),
            )}
          </span>
        )}
      </CardHead>
      {rewards.ok && badges ? (
        <>
          <BadgeGrid
            locale={locale}
            badges={badges}
            stageNames={stageNames}
            milestones={milestones}
            timeZone={timeZone}
          />
          {!milestones.ok && <p className="hint">{t.milestonesFailed}</p>}
        </>
      ) : (
        !rewards.ok && <CardFailed result={rewards} locale={locale} />
      )}
    </Card>
  );
}

function xpTone(xp: number) {
  return xp > 0 ? 'success' : xp < 0 ? 'warning' : 'neutral';
}

function LedgerTable({
  locale,
  ledger,
  timeZone,
}: {
  locale: Locale;
  ledger: LedgerRow[];
  timeZone: string | null;
}) {
  const t = achievementsText[locale];
  const columns = t.columns;
  return (
    <div className="achievements-ledger-wrap">
      <table
        className="progress-table achievements-ledger"
        aria-labelledby={ledgerId}
      >
        <thead>
          <tr>
            <th scope="col">{columns.event}</th>
            <th scope="col">{columns.date}</th>
            <th scope="col">{columns.xp}</th>
          </tr>
        </thead>
        <tbody>
          {ledger.map((entry) => (
            <tr key={entry.id}>
              <td data-label={columns.event}>
                {/* One child, so the narrow-screen label grid keeps the
                    correction note in the value column with its event. */}
                <div className="achievements-ledger-event-cell">
                  <span className="achievements-ledger-event">
                    {ledgerEventText(locale, entry.eventKind, entry.entryKind)}
                  </span>
                  {entry.entryKind === 'reversal' && (
                    <span className="achievements-ledger-note">
                      {t.correctionNote}
                    </span>
                  )}
                </div>
              </td>
              <td data-label={columns.date}>
                <time dateTime={entry.createdAt}>
                  {ledgerMomentText(locale, entry.createdAt, timeZone)}
                </time>
              </td>
              <td data-label={columns.xp}>
                <StatusBadge tone={xpTone(entry.xp)}>
                  <bdi dir="ltr">{xpText(locale, entry.xp)}</bdi>
                </StatusBadge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LedgerCard({
  locale,
  rewards,
  timeZone,
}: {
  locale: Locale;
  rewards: Rewards;
  timeZone: string | null;
}) {
  const t = achievementsText[locale];
  return (
    <Card
      tone="outlined"
      className="habits-card achievements-ledger-card"
      aria-labelledby={ledgerId}
    >
      <CardHead id={ledgerId} icon={<BookIcon />} title={t.ledgerTitle} />
      {!rewards.ok ? (
        <CardFailed result={rewards} locale={locale} />
      ) : (
        <>
          <p className="hint">{t.newestFirst}</p>
          <p className="hint">{t.provisional}</p>
          {rewards.data.ledger.length === 0 ? (
            <p>{t.ledgerEmpty}</p>
          ) : (
            <LedgerTable
              locale={locale}
              ledger={rewards.data.ledger}
              timeZone={timeZone}
            />
          )}
        </>
      )}
    </Card>
  );
}

function StreakChip({
  locale,
  current,
}: {
  locale: Locale;
  current: number | null;
}) {
  const t = achievementsText[locale];
  if (current === null)
    return <StatusBadge tone="neutral">{t.streakUnavailable}</StatusBadge>;
  if (current === 0)
    return <StatusBadge tone="neutral">{t.noStreak}</StatusBadge>;
  return <StatusBadge tone="info">{daysText(locale, current)}</StatusBadge>;
}

function StreakRules({
  locale,
  timeZone,
  timeZoneFailed,
}: {
  locale: Locale;
  timeZone: string | null;
  timeZoneFailed: boolean;
}) {
  const t = achievementsText[locale];
  // UTC and GMT are valid saved zones; only a missing or invalid one is "not
  // saved", and a failed read is neither.
  const saved = timeZone !== null && timeZoneSchema.safeParse(timeZone).success;
  const zone = resolveTimeZone(timeZone);
  const hour = `${String(streakConfig.graceHours).padStart(2, '0')}:00`;
  return (
    <ul className="achievements-streak-rules">
      <li>{t.ruleVerified}</li>
      <li>
        {t.ruleGraceBefore}
        <bdi dir="ltr">{hour}</bdi>
        {t.ruleGraceAfter}
      </li>
      <li>{t.ruleNoLoss}</li>
      <li>
        {timeZoneFailed ? (
          t.ruleZoneUnread
        ) : !saved ? (
          t.ruleUtc
        ) : (
          <>
            {t.ruleZoneBefore}
            <bdi dir="ltr">{zone}</bdi>
            {t.ruleZoneAfter}
          </>
        )}
      </li>
    </ul>
  );
}

function StreakCard({
  locale,
  streak,
  timeZone,
  timeZoneFailed,
}: {
  locale: Locale;
  streak: Streak;
  timeZone: string | null;
  timeZoneFailed: boolean;
}) {
  const t = achievementsText[locale];
  return (
    <Card
      tone="outlined"
      className="habits-card achievements-streak"
      aria-labelledby={streakId}
    >
      <CardHead id={streakId} icon={<FlameIcon />} title={t.streakTitle}>
        {streak.ok && (
          <StreakChip locale={locale} current={streak.data.current} />
        )}
      </CardHead>
      {!streak.ok ? (
        <CardFailed result={streak} locale={locale} />
      ) : (
        <>
          <dl className="achievements-streak-facts">
            <div>
              <dt>{t.longest}</dt>
              <dd>
                {streak.data.longest === 0
                  ? t.noneYet
                  : daysText(locale, streak.data.longest)}
              </dd>
            </div>
            <div>
              <dt>{t.lastDay}</dt>
              <dd>
                {streak.data.lastAttributedDate === null ? (
                  t.noneYet
                ) : (
                  <time dateTime={streak.data.lastAttributedDate}>
                    {calendarDateText(locale, streak.data.lastAttributedDate)}
                  </time>
                )}
              </dd>
            </div>
          </dl>
          {streak.data.ruleVersion === streakConfig.ruleVersion && (
            <StreakRules
              locale={locale}
              timeZone={timeZone}
              timeZoneFailed={timeZoneFailed}
            />
          )}
        </>
      )}
    </Card>
  );
}

function NoteCard({ locale }: { locale: Locale }) {
  const t = achievementsText[locale];
  return (
    <Card tone="tonal" className="achievements-note" aria-labelledby={noteId}>
      <div className="achievements-note-head">
        <InfoIcon />
        <h2 id={noteId}>{t.noteTitle}</h2>
      </div>
      <p className="achievements-note-body">{t.noteBody}</p>
    </Card>
  );
}

export function AchievementsView({
  locale,
  rewards,
  streak,
  milestones,
  timeZone,
  timeZoneFailed = false,
  stageNames,
  retry = false,
}: {
  locale: Locale;
  rewards: Rewards;
  streak: Streak;
  /** The milestone and 7-day badges (#84c). */
  milestones: Milestones;
  /** The saved zone, or null when none is saved or the read failed. */
  timeZone: string | null;
  /** True when the saved preferences could not be read. */
  timeZoneFailed?: boolean;
  stageNames: Record<string, string>;
  /** Some cards failed while the server answered others (183c). */
  retry?: boolean;
}) {
  return (
    <section className="page-content achievements-page">
      <AchievementsHeader locale={locale} rewards={rewards} />
      {retry ? <PartialBanner locale={locale} /> : null}
      <div className="achievements-grid">
        <BadgesCard
          locale={locale}
          rewards={rewards}
          stageNames={stageNames}
          milestones={milestones}
          timeZone={timeZone}
        />
        <div className="achievements-side">
          <StreakCard
            locale={locale}
            streak={streak}
            timeZone={timeZone}
            timeZoneFailed={timeZoneFailed}
          />
          <NoteCard locale={locale} />
        </div>
        <LedgerCard locale={locale} rewards={rewards} timeZone={timeZone} />
      </div>
    </section>
  );
}

export function AchievementsSignedOut({ locale }: { locale: Locale }) {
  const t = achievementsText[locale];
  return (
    <section className="page-content achievements-page">
      <AchievementsHeader locale={locale} />
      <div className="achievements-signed-out">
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
