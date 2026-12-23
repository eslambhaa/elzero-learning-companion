import Link from 'next/link';
import { Banner, Card } from '@elzero/ui';
import {
  communityConfig,
  type EtaResponse,
  type ProgressResponse,
  type ReviewQueueResponse,
  type RoadmapResponse,
  type WeeklySummaryResponse,
} from '@elzero/shared';
import type { ApiResult } from '../api-preferences';
import { certificateText } from '../certificate/certificate-text';
import { dashboardText } from '../dashboard/dashboard-copy';
import { EtaCard, ReviewBlock, WeeklyCard } from '../habits-blocks';
import { continueHref, habitsText } from '../habits-view';
import { MilestoneCelebration } from '../milestone-celebration';
import { PartialBanner } from '../partial-banner';
import type { Locale } from '../preferences';
import {
  countLabel,
  roadmapErrorMessage,
  roadmapText,
} from '../roadmap/roadmap-copy';
import {
  ChecklistIcon,
  InfoIcon,
  ListIcon,
  StageTile,
} from '../roadmap/roadmap-icons';
import {
  orderStages,
  stageTitle,
  type StageClassification,
  type StageSummary,
} from '../roadmap/stage-model';
import {
  CardFailed,
  CardHead,
  SelfReportCard,
  TrackCard,
  WeightedCard,
} from '../track-cards';
import { progressText } from './progress-copy';

// The Progress page (#82b, Figma Progress frames). A server module: the page
// fetches every result and builds the stage summaries on the server, and this
// view only renders them. Each card handles its own result, so one failed
// request never blanks another card. The page makes no writes.

type Text = (typeof progressText)['en'];
type Progress = ApiResult<ProgressResponse>;
type Stage = RoadmapResponse['stages'][number];
type Counts = { completed: number; required: number };

const signInHref = '/login?next=/progress';
const summaryId = 'progress-summary-title';
const breakdownId = 'progress-breakdown-title';
const evidenceId = 'progress-evidence-title';
const stagesId = 'progress-stages-title';

/** The page header; the release chip shows only with a progress result. */
export function ProgressHeader({
  locale,
  progress,
}: {
  locale: Locale;
  progress?: Progress;
}) {
  const t = progressText[locale];
  const version = progress?.ok ? progress.data.version : undefined;
  return (
    <header className="progress-header">
      <div className="progress-header-text">
        <div className="eyebrow">
          <span aria-hidden="true" />
          {t.eyebrow}
        </div>
        <h1>{t.title}</h1>
        <p className="progress-description">{t.description}</p>
      </div>
      {version !== undefined && (
        <span className="progress-release-chip">
          {version ? (
            <>
              {t.releaseChip} <bdi>{version.label}</bdi>
            </>
          ) : (
            t.noRelease
          )}
        </span>
      )}
    </header>
  );
}

function Summary({ progress, locale }: { progress: Progress; locale: Locale }) {
  const t = progressText[locale];
  const d = dashboardText[locale];
  let body;
  if (!progress.ok) body = <CardFailed result={progress} locale={locale} />;
  else {
    const data = progress.data;
    const released = data.version !== null;
    const full = data.completion.full;
    body = (
      <>
        <div className="progress-stats">
          <TrackCard
            title={d.coreTitle}
            breakdown={data.completion.core}
            released={released}
            unclassified={data.unclassifiedStageCount}
            community={false}
            locale={locale}
          />
          <TrackCard
            title={d.fullTitle}
            breakdown={full}
            released={released}
            unclassified={0}
            community={
              full.percent !== null &&
              full.percent >= communityConfig.joinThresholdPct
            }
            locale={locale}
          />
          <WeightedCard
            title={t.weightedTitle}
            note={t.weightedNote}
            ratio={data.weighted.full}
            released={released}
            locale={locale}
          />
          <SelfReportCard
            title={t.selfTitle}
            note={t.selfNote}
            count={data.evidence.bySource.selfReport}
            released={released}
            locale={locale}
          />
        </div>
        {released && <p className="hint">{t.completionNote}</p>}
      </>
    );
  }
  return (
    <section className="progress-summary" aria-labelledby={summaryId}>
      <h2 id={summaryId} className="visually-hidden">
        {t.summaryTitle}
      </h2>
      {body}
    </section>
  );
}

function ratioCell(counts: Counts) {
  return (
    <bdi dir="ltr">
      {counts.completed} / {counts.required}
    </bdi>
  );
}

function Breakdown({
  progress,
  locale,
}: {
  progress: Progress;
  locale: Locale;
}) {
  const t = progressText[locale];
  let body;
  if (!progress.ok) body = <CardFailed result={progress} locale={locale} />;
  else if (progress.data.version === null)
    body = <p className="hint">{t.noRelease}</p>;
  else {
    const { core, full } = progress.data.completion;
    const rows = [
      ['lessons', t.lessons],
      ['assignments', t.assignments],
      ['quizzes', t.quizzes],
    ] as const;
    body = (
      <>
        <table className="progress-table" aria-labelledby={breakdownId}>
          <thead>
            <tr>
              <th scope="col">{t.itemColumn}</th>
              <th scope="col">{t.coreColumn}</th>
              <th scope="col">{t.fullColumn}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([key, label]) => (
              <tr key={key}>
                <th scope="row">{label}</th>
                <td data-label={t.coreColumn}>
                  {core ? ratioCell(core[key]) : t.notAvailable}
                </td>
                <td data-label={t.fullColumn}>{ratioCell(full[key])}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {full.quizzes.required > 0 && <p className="hint">{t.quizNote}</p>}
      </>
    );
  }
  return (
    <Card
      className="habits-card progress-card progress-breakdown"
      aria-labelledby={breakdownId}
    >
      <CardHead
        id={breakdownId}
        icon={<ChecklistIcon />}
        title={t.breakdownTitle}
      />
      {body}
    </Card>
  );
}

function Facts({ items }: { items: ReadonlyArray<readonly [string, string]> }) {
  return (
    <dl className="progress-facts">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <bdi dir="ltr">{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Evidence({
  progress,
  locale,
}: {
  progress: Progress;
  locale: Locale;
}) {
  const t = progressText[locale];
  let body;
  if (!progress.ok) body = <CardFailed result={progress} locale={locale} />;
  else if (progress.data.version === null)
    body = <p className="hint">{t.noRelease}</p>;
  else {
    const { bySource, byVerification } = progress.data.evidence;
    body = (
      <>
        <Facts
          items={[
            [t.githubUrl, String(bySource.githubUrl)],
            [t.verified, String(byVerification.verified)],
            [t.unverified, String(byVerification.unverified)],
          ]}
        />
        <p className="hint">{t.evidenceNote}</p>
      </>
    );
  }
  return (
    <Card
      className="habits-card progress-card progress-evidence"
      aria-labelledby={evidenceId}
    >
      <CardHead id={evidenceId} icon={<InfoIcon />} title={t.evidenceTitle} />
      {body}
    </Card>
  );
}

function AccessTotals({
  progress,
  locale,
}: {
  progress: Progress;
  locale: Locale;
}) {
  const t = progressText[locale];
  if (!progress.ok || progress.data.version === null) return null;
  const { unlocked, total, states } = progress.data.stageUnlock;
  return (
    <div className="progress-access">
      <p className="hint">{t.accessTotals}</p>
      <Facts
        items={[
          [t.openStages, `${unlocked} / ${total}`],
          [t.completed, String(states.completed)],
          [t.available, String(states.available)],
          [t.locked, String(states.locked)],
          [t.undetermined, String(states.unknown)],
        ]}
      />
    </div>
  );
}

function TypeBadge({
  classification,
  locale,
}: {
  classification: StageClassification;
  locale: Locale;
}) {
  const r = roadmapText[locale];
  if (classification === 'unknown')
    return <span className="roadmap-badge">{r.unknownSection}</span>;
  return (
    <span className={`roadmap-badge roadmap-badge-${classification}`}>
      {classification === 'main' ? r.main : r.extra}
    </span>
  );
}

function StatedCounts({
  summary,
  t,
  locale,
}: {
  summary: StageSummary | undefined;
  t: Text;
  locale: Locale;
}) {
  if (
    !summary ||
    summary.lessonCount === null ||
    summary.assignmentCount === null
  )
    return <>{t.notAvailable}</>;
  // One element, so the narrow-screen grid cell has a single item.
  return (
    <span>
      <bdi>{countLabel(locale, 'lesson', summary.lessonCount)}</bdi>
      {' • '}
      <bdi>{countLabel(locale, 'assignment', summary.assignmentCount)}</bdi>
    </span>
  );
}

function StageTable({
  stages,
  summaries,
  locale,
}: {
  stages: readonly Stage[];
  summaries: Readonly<Record<string, StageSummary>>;
  locale: Locale;
}) {
  const t = progressText[locale];
  const r = roadmapText[locale];
  return (
    <div className="progress-table-wrap">
      <table
        className="progress-table progress-stage-table"
        aria-labelledby={stagesId}
      >
        <thead>
          <tr>
            <th scope="col">{t.course}</th>
            <th scope="col">{t.type}</th>
            <th scope="col">{t.required}</th>
            <th scope="col">{t.access}</th>
          </tr>
        </thead>
        <tbody>
          {orderStages(stages, summaries).map((stage) => (
            <tr key={stage.key}>
              <th scope="row">
                <span className="progress-stage-course">
                  <StageTile
                    stageKey={stage.key}
                    className="progress-stage-tile"
                  />
                  <Link
                    className="progress-stage-link"
                    href={continueHref(stage.key)}
                    prefetch={false}
                  >
                    <bdi>{stageTitle(stage, locale) || stage.key}</bdi>
                  </Link>
                </span>
              </th>
              <td data-label={t.type}>
                <TypeBadge
                  classification={stage.classification}
                  locale={locale}
                />
              </td>
              <td data-label={t.required}>
                <StatedCounts
                  summary={
                    Object.hasOwn(summaries, stage.key)
                      ? summaries[stage.key]
                      : undefined
                  }
                  t={t}
                  locale={locale}
                />
              </td>
              <td data-label={t.access}>
                {stage.access.state === 'locked' ? (
                  <span className="roadmap-badge roadmap-badge-warning">
                    {r.locked}
                  </span>
                ) : (
                  <span className="progress-muted">{t.accessUnknown}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stages({
  progress,
  roadmap,
  summaries,
  locale,
}: {
  progress: Progress;
  roadmap: ApiResult<RoadmapResponse>;
  summaries: Readonly<Record<string, StageSummary>>;
  locale: Locale;
}) {
  const t = progressText[locale];
  const r = roadmapText[locale];
  let body;
  if (!roadmap.ok)
    body =
      roadmap.error === 'unauthenticated' ? (
        <p className="hint">{r.login}</p>
      ) : (
        <Banner tone="warning">
          {roadmapErrorMessage(locale, roadmap.error)}
        </Banner>
      );
  else if (roadmap.data.version === null)
    body = <p className="hint">{r.empty}</p>;
  else if (roadmap.data.stages.length === 0)
    body = <p className="hint">{r.noStages}</p>;
  else
    body = (
      <StageTable
        stages={roadmap.data.stages}
        summaries={summaries}
        locale={locale}
      />
    );
  return (
    <Card
      className="habits-card progress-card progress-stages"
      aria-labelledby={stagesId}
    >
      <CardHead id={stagesId} icon={<ListIcon />} title={t.stagesTitle}>
        <p className="hint progress-stages-note">{t.stagesNote}</p>
      </CardHead>
      <AccessTotals progress={progress} locale={locale} />
      {body}
    </Card>
  );
}

export function ProgressView({
  locale,
  week,
  eta,
  review,
  progress,
  roadmap,
  summaries,
  retry = false,
}: {
  locale: Locale;
  week: ApiResult<WeeklySummaryResponse>;
  eta: ApiResult<EtaResponse>;
  review: ApiResult<ReviewQueueResponse>;
  progress: Progress;
  roadmap: ApiResult<RoadmapResponse>;
  summaries: Readonly<Record<string, StageSummary>>;
  /** Some cards failed while the server answered others (183c). */
  retry?: boolean;
}) {
  return (
    <section className="page-content progress-page">
      <ProgressHeader locale={locale} progress={progress} />
      {retry ? <PartialBanner locale={locale} /> : null}
      <MilestoneCelebration
        percent={progress.ok ? progress.data.completion.full.percent : null}
        curriculum={progress.ok ? (progress.data.version?.label ?? null) : null}
        locale={locale}
      />
      <Summary progress={progress} locale={locale} />
      <div className="progress-details">
        <Breakdown progress={progress} locale={locale} />
        <Evidence progress={progress} locale={locale} />
      </div>
      <Stages
        progress={progress}
        roadmap={roadmap}
        summaries={summaries}
        locale={locale}
      />
      <div className="habits-grid">
        <WeeklyCard result={week} locale={locale} />
        <EtaCard result={eta} locale={locale} />
        <ReviewBlock result={review} locale={locale} />
      </div>
      <p className="certificate-entry">
        <Link
          href="/certificate"
          className="dashboard-pill dashboard-pill-outlined"
        >
          {certificateText[locale].fromProgress}
        </Link>
      </p>
    </section>
  );
}

export function ProgressSignedOut({ locale }: { locale: Locale }) {
  const t = progressText[locale];
  return (
    <section className="page-content progress-page">
      <ProgressHeader locale={locale} />
      <div className="progress-signed-out">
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
