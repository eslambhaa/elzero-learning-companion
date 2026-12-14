import type { RubricVersion, RubricVersionsResponse } from '@elzero/shared';
import { AppIcon, Card } from '@elzero/ui';
import type { Locale } from '../../preferences';
import { adminActionsCopy, fill } from '../actions-copy';
import { adminReviewsCopy } from '../reviews-copy';

// /admin/rubrics (#37, 37c): every rubric version, newest first, read-only.
// The owner approves a draft in the database (question 1); the page says
// when a draft could not be approved because its criteria do not total 100.
// Criterion labels are the ones of the review screen; an unknown key is
// shown as the key. The operator's login name never reaches this page.
export function RubricsView({
  locale,
  rubrics,
}: {
  locale: Locale;
  rubrics: RubricVersionsResponse | null;
}) {
  const t = adminActionsCopy[locale];
  const r = t.rubrics;
  const labels: Record<string, string> = adminReviewsCopy[locale].criteria;
  if (!rubrics)
    return (
      <p className="alert" role="alert">
        {r.unavailable} <a href="">{t.reload}</a>
      </p>
    );
  const tag = locale === 'ar' ? 'ar-EG' : 'en';
  const number = new Intl.NumberFormat(tag);
  const date = new Intl.DateTimeFormat(tag, {
    dateStyle: 'long',
    timeZone: 'UTC',
  });
  const versions = [...rubrics.versions].sort((a, b) => b.version - a.version);
  const note = <p className="admin-note">{r.intro}</p>;
  if (versions.length === 0)
    return (
      <>
        {note}
        <p>{r.empty}</p>
      </>
    );
  const approval = (version: RubricVersion) => {
    if (!version.approval)
      return version.status === 'approved' ? <p>{r.setUp}</p> : null;
    const when = (
      <time dateTime={version.approval.occurredAt}>
        {date.format(new Date(version.approval.occurredAt))}
      </time>
    );
    const [before, after] = (
      version.approval.by === 'operator' ? r.approvedByOwner : r.approvedByAdmin
    ).split('{date}');
    return (
      <>
        <p>
          {before}
          {when}
          {after}
        </p>
        {version.approval.reason && (
          <p>
            {r.approvalReason} <bdi dir="auto">{version.approval.reason}</bdi>
          </p>
        )}
      </>
    );
  };
  return (
    <>
      {note}
      {versions.map((version) => {
        const name = fill(r.version, {
          version: number.format(version.version),
        });
        const headingId = `rubric-${version.version}`;
        const criteria = [...version.criteria].sort(
          (a, b) => a.position - b.position,
        );
        return (
          <Card
            key={version.version}
            className="admin-card admin-rubric-card"
            aria-labelledby={headingId}
          >
            <div className="admin-card-head">
              <AppIcon name="tune" />
              <h2 id={headingId}>{name}</h2>
            </div>
            <dl className="admin-facts admin-review-facts">
              <div>
                <dt>{r.statusLabel}</dt>
                <dd>{r.statuses[version.status]}</dd>
              </div>
              <div>
                <dt>{r.created}</dt>
                <dd>
                  <time dateTime={version.createdAt}>
                    {date.format(new Date(version.createdAt))}
                  </time>
                </dd>
              </div>
            </dl>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <caption className="visually-hidden">
                  {fill(r.caption, { version: number.format(version.version) })}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{r.criterionColumn}</th>
                    <th scope="col">{r.pointsColumn}</th>
                  </tr>
                </thead>
                <tbody>
                  {criteria.map((criterion) => (
                    <tr key={criterion.key}>
                      <td data-label={r.criterionColumn}>
                        {labels[criterion.key] ?? (
                          <bdi dir="ltr" className="mono">
                            {criterion.key}
                          </bdi>
                        )}
                      </td>
                      <td data-label={r.pointsColumn}>
                        {number.format(criterion.maxPoints)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">{r.total}</th>
                    {/* No data-label: the row header already says Total on
                        narrow screens. */}
                    <td>{number.format(version.total)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {approval(version)}
            {version.status === 'draft' && version.total !== 100 && (
              <p className="admin-note">
                {fill(r.notApprovable, { total: number.format(version.total) })}
              </p>
            )}
          </Card>
        );
      })}
    </>
  );
}
