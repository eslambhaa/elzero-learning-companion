import type { ReactNode } from 'react';
import { analyticsConfig, type AnalyticsResponse } from '@elzero/shared';
import { AppIcon, Button, Card } from '@elzero/ui';
import type { AnalyticsError } from '../../api-client';
import type { Locale } from '../../preferences';
import { fill } from '../actions-copy';
import { adminAnalyticsCopy } from '../analytics-copy';

type Cell = AnalyticsResponse['excludedOtherVersion'];
type Stage = AnalyticsResponse['stages'][number];
// Reads per admin per minute, as the API allows (docs/architecture.md).
const readsPerMinute = 10;
export const weekOptions = [4, 8, 12, 26] as const;

// /admin/analytics (#39, part 39b): the figures of GET /v1/admin/analytics,
// read-only, in plain tables. The view computes nothing: it never adds up,
// subtracts or estimates a hidden cell. Every cell goes through one helper:
// a shown count, "fewer than 5" for a primary suppressed cell (its true value
// is 0 to 4), "hidden" for a secondary one (a stage part beside a shown
// reached, or the activation total, which can hide 5 or more), "Pending" for
// a period that has not ended, and "not shown" for a rate left out.
export function AnalyticsView({
  locale,
  report,
  error,
  weeks,
}: {
  locale: Locale;
  report: AnalyticsResponse | null;
  error: AnalyticsError | null;
  weeks: number;
}) {
  const t = adminAnalyticsCopy[locale];
  const tag = locale === 'ar' ? 'ar-EG' : 'en';
  const number = new Intl.NumberFormat(tag);
  const percent = new Intl.NumberFormat(tag, {
    style: 'percent',
    maximumFractionDigits: 1,
  });
  const day = new Intl.DateTimeFormat(tag, {
    dateStyle: 'long',
    timeZone: 'UTC',
  });
  const moment = new Intl.DateTimeFormat(tag, {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  });

  const form = (
    <Card className="admin-card admin-weeks-card">
      <form
        className="analytics-weeks admin-form"
        action="/admin/analytics"
        method="get"
      >
        <div className="field">
          <label htmlFor="analytics-weeks">{t.weeks.label}</label>
          <select
            id="analytics-weeks"
            name="weeks"
            defaultValue={String(weeks)}
          >
            {weekOptions.map((option) => (
              <option key={option} value={String(option)}>
                {fill(option > 10 ? t.weeks.optionMany : t.weeks.optionFew, {
                  weeks: number.format(option),
                })}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit">{t.weeks.submit}</Button>
      </form>
    </Card>
  );

  if (error || !report) {
    const text =
      error === 'rate_limited'
        ? t.errors.rateLimited
        : error === 'analytics_unavailable'
          ? t.errors.analyticsUnavailable
          : t.errors.unavailable;
    return (
      <>
        {form}
        <p className="alert" role="alert">
          {text} <a href="">{t.reload}</a>
        </p>
      </>
    );
  }

  const min = number.format(report.minCell);
  const label = {
    fewer: fill(t.cells.fewer, { min }),
    hidden: t.cells.hidden,
    pending: t.cells.pending,
    notShown: t.cells.notShown,
  };
  // The one cell helper. `secondary` marks a suppressed cell that can hide
  // 5 or more; null is a period that has not ended.
  const count = (cell: Cell | null, secondary = false) => {
    if (cell === null) return label.pending;
    if (!cell.suppressed) return number.format(cell.value);
    return secondary ? label.hidden : label.fewer;
  };
  const rate = (value: number | null, pending = false) =>
    value !== null
      ? percent.format(value)
      : pending
        ? label.pending
        : label.notShown;
  // "Week of {date}": on narrow screens the column headers are hidden, so
  // the row header says by itself that the date is the week's start.
  const [weekOfBefore, weekOfAfter] = t.weekOf.split('{date}');
  const weekHeader = (weekStart: string) => (
    <th scope="row">
      {weekOfBefore}
      <time dateTime={weekStart}>
        <bdi>{day.format(new Date(`${weekStart}T00:00:00Z`))}</bdi>
      </time>
      {weekOfAfter}
    </th>
  );
  const td = (name: string, content: ReactNode) => (
    <td data-label={name}>{content}</td>
  );
  const shownWeeks = number.format(weeks);

  const a = t.activation;
  const activationColumns = [
    a.signedUp,
    a.anyAction,
    a.activated,
    a.rate,
    a.onboarding,
  ];
  const funnel = (
    row: AnalyticsResponse['activation']['total'],
    total: boolean,
  ) => {
    const cells = [
      count(row.signedUp, total),
      count(row.anyLearningAction, total),
      count(row.activated, total),
      rate(row.activationRate, row.activated === null),
      count(row.onboardingCompleted, total),
    ];
    return cells.map((cell, i) => (
      <td key={activationColumns[i]} data-label={activationColumns[i]}>
        {cell}
      </td>
    ));
  };

  const r = t.retention;
  const offsetName = (offset: number) =>
    fill(r.offset, { n: number.format(offset) });

  const s = t.stages;
  const dropped = fill(s.dropped, { days: number.format(report.inactiveDays) });
  const stageColumns = [s.reached, s.finished, s.inProgress, dropped, s.rate];
  const stageName = (stage: Stage) => {
    const title =
      locale === 'ar'
        ? (stage.titleAr ?? stage.titleEn)
        : (stage.titleEn ?? stage.titleAr);
    if (title) return <bdi dir="auto">{title}</bdi>;
    return (
      <bdi dir="ltr" className="mono">
        {stage.key}
      </bdi>
    );
  };
  // Shown with or without a published version: with none, the API still
  // counts every learner with a learning action here.
  const excludedLine = (
    <p>{fill(s.excluded, { cell: count(report.excludedOtherVersion) })}</p>
  );
  const [versionBefore, versionAfter] = s.version.split('{label}');
  const [generatedBefore, generatedAfter] =
    t.overview.generated.split('{time}');

  return (
    <>
      {form}
      <Card
        className="admin-card admin-overview-card"
        aria-labelledby="analytics-overview"
      >
        <div className="admin-card-head">
          <AppIcon name="info" />
          <h2 id="analytics-overview">{t.overview.heading}</h2>
        </div>
        <p>
          {generatedBefore}
          <time dateTime={report.generatedAt}>
            <bdi>
              {moment.format(new Date(report.generatedAt))} {t.utc}
            </bdi>
          </time>
          {generatedAfter}
        </p>
        <p>{t.overview.cohorts}</p>
        <p>
          {fill(t.overview.onLoad, { loads: number.format(readsPerMinute) })}
        </p>
        <p>
          {fill(t.overview.small, {
            low: number.format(1),
            max: number.format(report.minCell - 1),
            fewer: label.fewer,
          })}
        </p>
        <p>
          {t.overview.learningAction} {t.overview.activity}
        </p>
        <p>
          {fill(t.overview.dropped, {
            days: number.format(report.inactiveDays),
          })}
        </p>
        <h3>{t.overview.legend}</h3>
        <dl className="analytics-legend">
          <div>
            <dt>{label.pending}</dt>
            <dd>{t.overview.pending}</dd>
          </div>
          <div>
            <dt>{label.hidden}</dt>
            <dd>{fill(t.overview.hidden, { min })}</dd>
          </div>
          <div>
            <dt>{label.notShown}</dt>
            <dd>{fill(t.overview.notShown, { min })}</dd>
          </div>
        </dl>
      </Card>

      <Card
        className="admin-card admin-activation-card"
        aria-labelledby="analytics-activation"
      >
        <div className="admin-card-head">
          <AppIcon name="progress" />
          <h2 id="analytics-activation">{a.heading}</h2>
        </div>
        <p>{a.definition}</p>
        {report.activation.cohorts.length === 0 ? (
          <p>{fill(a.empty, { weeks: shownWeeks })}</p>
        ) : (
          <>
            <div className="admin-table-wrap">
              <table
                className="admin-table analytics-table"
                aria-describedby="analytics-total-note"
              >
                <caption className="visually-hidden">{a.caption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{a.week}</th>
                    {activationColumns.map((name) => (
                      <th key={name} scope="col">
                        {name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.activation.cohorts.map((cohort) => (
                    <tr key={cohort.weekStart}>
                      {weekHeader(cohort.weekStart)}
                      {funnel(cohort, false)}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">{a.total}</th>
                    {funnel(report.activation.total, true)}
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="admin-note" id="analytics-total-note">
              {fill(a.totalNote, {
                fewer: label.fewer,
                hidden: label.hidden,
                pending: label.pending,
              })}{' '}
              {a.totalRate}
            </p>
            <p>{a.onboardingNote}</p>
          </>
        )}
      </Card>

      <Card
        className="admin-card admin-retention-card"
        aria-labelledby="analytics-retention"
      >
        <div className="admin-card-head">
          <AppIcon name="planner" />
          <h2 id="analytics-retention">{r.heading}</h2>
        </div>
        {report.retention.cohorts.length === 0 ? (
          <p>{fill(r.empty, { weeks: shownWeeks })}</p>
        ) : (
          <>
            <div className="admin-table-wrap">
              <table className="admin-table analytics-table">
                <caption className="visually-hidden">{r.caption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{r.week}</th>
                    <th scope="col">{r.size}</th>
                    {analyticsConfig.retentionOffsets.map((offset) => (
                      <th key={offset} scope="col">
                        {offsetName(offset)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.retention.cohorts.map((cohort) => (
                    <tr key={cohort.weekStart}>
                      {weekHeader(cohort.weekStart)}
                      {td(r.size, count(cohort.size))}
                      {analyticsConfig.retentionOffsets.map((offset) => {
                        const week = cohort.weeks.find(
                          (w) => w.offset === offset,
                        );
                        const name = offsetName(offset);
                        if (!week)
                          return (
                            <td key={offset} data-label={name}>
                              {label.notShown}
                            </td>
                          );
                        if (week.retained === null)
                          return (
                            <td key={offset} data-label={name}>
                              {label.pending}
                            </td>
                          );
                        return (
                          <td key={offset} data-label={name}>
                            <span className="analytics-pair">
                              <span>{count(week.retained)}</span>
                              <span>{rate(week.rate)}</span>
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="admin-note">
              {fill(r.note, {
                one: number.format(1),
                a: number.format(7),
                b: number.format(13),
                two: number.format(4),
                c: number.format(28),
                d: number.format(34),
              })}
            </p>
          </>
        )}
      </Card>

      <Card
        className="admin-card admin-stages-card"
        aria-labelledby="analytics-stages"
      >
        <div className="admin-card-head">
          <AppIcon name="roadmap" />
          <h2 id="analytics-stages">{s.heading}</h2>
        </div>
        {report.version === null ? (
          <>
            <p>{s.noVersion}</p>
            {excludedLine}
          </>
        ) : (
          <>
            <p>
              {versionBefore}
              <bdi dir="auto">{report.version.label}</bdi>
              {versionAfter}
            </p>
            {report.stages.length === 0 ? (
              <p>{s.noStages}</p>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table analytics-table">
                  <caption className="visually-hidden">{s.caption}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{s.stage}</th>
                      {stageColumns.map((name) => (
                        <th key={name} scope="col">
                          {name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.stages.map((stage, index) => {
                      // A suppressed part beside a shown reached can hide 5
                      // or more: the three parts are suppressed together.
                      const parts = !stage.reached.suppressed;
                      const cells = [
                        count(stage.reached),
                        count(stage.finished, parts),
                        count(stage.inProgress, parts),
                        count(stage.dropped, parts),
                        rate(stage.dropoutRate),
                      ];
                      return (
                        <tr key={index}>
                          <th scope="row">{stageName(stage)}</th>
                          {cells.map((cell, i) => (
                            <td
                              key={stageColumns[i]}
                              data-label={stageColumns[i]}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {excludedLine}
          </>
        )}
      </Card>
    </>
  );
}
