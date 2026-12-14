import Link from 'next/link';
import type { AuditEvent, AuditFeedResponse } from '@elzero/shared';
import { AppIcon, Card } from '@elzero/ui';
import type { Locale } from '../../preferences';
import { fill } from '../actions-copy';
import { adminRolesCopy } from '../roles-copy';

// /admin/audit (#37, 37a): the merged audit trail, newest first, as the API
// sends it. A table on wide screens; at narrow widths each row stacks as a
// card with its labels (styles.css). Ids are isolated left-to-right, reasons
// keep their own direction. A review event (37b) names its review by a short
// id and never the learner; with no recorded actor it says so. An admin
// action (37c) shows its detail: the signed XP and the reversed entry's
// short id, the learner whose certificate was revoked, or the rubric
// version. A certificate's row id or code never appears.
export function AuditView({
  locale,
  feed,
  older = false,
  expired = false,
}: {
  locale: Locale;
  feed: AuditFeedResponse | null;
  // True on a page reached through "Show older".
  older?: boolean;
  // True when the API refused the "Show older" cursor (400).
  expired?: boolean;
}) {
  const t = adminRolesCopy[locale];
  const a = t.auditPage;
  if (!feed)
    return (
      <p className="alert" role="alert">
        {expired ? (
          <>
            {a.expired} <Link href="/admin/audit">{a.newest}</Link>
          </>
        ) : (
          <>
            {a.unavailable} <a href="">{t.reload}</a>
          </>
        )}
      </p>
    );
  const times = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'long',
    timeStyle: 'medium',
    timeZone: 'UTC',
  });
  const none = (
    <>
      <span aria-hidden="true">–</span>
      <span className="visually-hidden">{a.none}</span>
    </>
  );
  const id = (value: string | null) =>
    value ? (
      <bdi dir="ltr" className="mono">
        {value}
      </bdi>
    ) : (
      none
    );
  const by = (event: AuditEvent) =>
    event.actor.kind === 'operator'
      ? a.owner
      : event.actor.kind === 'none'
        ? a.noAccount
        : id(event.actor.userId);
  const numbers = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en');
  const signed = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    signDisplay: 'exceptZero',
  });
  const short = (value: string) => (
    <bdi dir="ltr" className="mono" title={value}>
      {`${value.slice(0, 8)}\u2026`}
    </bdi>
  );
  const details = (event: AuditEvent) => {
    if (event.action === 'xp.reverse' && event.xpDelta !== null)
      return (
        <>
          <bdi dir="ltr">{signed.format(event.xpDelta)}</bdi> {a.xpUnit}
          {event.xpLedgerId && (
            <>
              {' '}
              ({a.xpEntry} {short(event.xpLedgerId)})
            </>
          )}
        </>
      );
    if (event.action === 'certificate.revoke' && event.targetUserId)
      return (
        <>
          {a.certificateOf} {id(event.targetUserId)}
        </>
      );
    if (event.action === 'rubric.approve' && event.rubricVersion !== null)
      return fill(a.rubricVersion, {
        version: numbers.format(event.rubricVersion),
      });
    return none;
  };
  const review = (value: string | null) =>
    value ? (
      <bdi dir="ltr" className="mono" title={value}>
        {`${value.slice(0, 8)}\u2026`}
      </bdi>
    ) : (
      none
    );
  return (
    <Card
      className="admin-card admin-feed-card"
      aria-labelledby="admin-feed-title"
    >
      <div className="admin-card-head">
        <AppIcon name="info" />
        <h2 id="admin-feed-title">{a.caption}</h2>
      </div>
      {feed.events.length === 0 ? (
        <p>{a.empty}</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table admin-audit-table">
            <caption className="visually-hidden">{a.caption}</caption>
            <thead>
              <tr>
                <th scope="col">{a.timeColumn}</th>
                <th scope="col">{a.actionColumn}</th>
                <th scope="col">{a.byColumn}</th>
                <th scope="col">{a.targetColumn}</th>
                <th scope="col">{a.roleColumn}</th>
                <th scope="col">{a.versionColumn}</th>
                <th scope="col">{a.reasonColumn}</th>
                <th scope="col">{a.reviewColumn}</th>
                <th scope="col">{a.detailsColumn}</th>
              </tr>
            </thead>
            <tbody>
              {feed.events.map((event) => (
                <tr key={event.id}>
                  <td data-label={a.timeColumn}>
                    <time dateTime={event.occurredAt}>
                      {times.format(new Date(event.occurredAt))}{' '}
                      <bdi>{a.utc}</bdi>
                    </time>
                  </td>
                  <td data-label={a.actionColumn}>{t.actions[event.action]}</td>
                  <td data-label={a.byColumn}>{by(event)}</td>
                  <td data-label={a.targetColumn}>{id(event.targetUserId)}</td>
                  <td data-label={a.roleColumn}>
                    {event.role ? t.roles[event.role] : none}
                  </td>
                  <td data-label={a.versionColumn}>
                    {id(event.contentVersionId)}
                  </td>
                  <td data-label={a.reasonColumn}>
                    {event.reason ? <bdi dir="auto">{event.reason}</bdi> : none}
                  </td>
                  <td data-label={a.reviewColumn}>{review(event.reviewId)}</td>
                  <td data-label={a.detailsColumn}>{details(event)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(feed.nextCursor || older) && (
        <p className="admin-pager">
          {older && <Link href="/admin/audit">{a.newest}</Link>}
          {feed.nextCursor && (
            <Link
              href={`/admin/audit?cursor=${encodeURIComponent(feed.nextCursor)}`}
            >
              {a.older}
            </Link>
          )}
        </p>
      )}
    </Card>
  );
}
