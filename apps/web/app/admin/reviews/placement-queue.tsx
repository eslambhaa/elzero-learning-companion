'use client';

import type { PlacementReviewQueue } from '@elzero/shared';
import { AppIcon, Button, Card } from '@elzero/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import type { ReviewError } from '../../api-client';
import type { Locale } from '../../preferences';
import { adminPlacementReviewsCopy } from '../placement-reviews-copy';
import type { PlacementReviewActionResult } from './placement-actions';

export type PlacementQueueActions = {
  claim: (
    attemptId: string,
  ) => Promise<PlacementReviewActionResult<{ attemptId: string }>>;
};

type Row = PlacementReviewQueue['reviews'][number];

// The API answers at most 50 rows (issue 117, spec §4.1).
const queueMax = 50;

// The placement practicals list on /admin/reviews (issue 117, part 117b), under the
// assignment queue and in the same table language: the practicals waiting
// for a reviewer and the caller's own claims, as GET /v1/placement-reviews
// sends them. The learner is never shown; the database leaves out the
// caller's own attempts. Claim is decided again by the API and the
// database; a conflict reloads the list.
export function PlacementQueueView({
  locale,
  queue,
  actions,
  now,
}: {
  locale: Locale;
  queue: PlacementReviewQueue | null;
  actions: PlacementQueueActions;
  // The time the page was rendered, for the Overdue label.
  now: Date | number;
}) {
  const t = adminPlacementReviewsCopy[locale];
  const q = t.queue;
  const id = useId();
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [message, setMessage] = useState('');
  const [error, setError] = useState<ReviewError | null>(null);
  // The pressed button is disabled while the claim runs (and its row may
  // be gone after a refresh), so focus moves to the result on a failure.
  const [failures, setFailures] = useState(0);
  const resultRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (failures > 0) resultRef.current?.focus();
  }, [failures]);
  const times = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  });
  const nowTime = new Date(now).getTime();
  const titleId = `${id}-title`;

  function claim(row: Row) {
    setMessage('');
    setError(null);
    startTransition(async () => {
      const result = await actions.claim(row.attemptId);
      if (result.ok) {
        router.push(`/admin/reviews/placement/${result.data.attemptId}`);
        return;
      }
      setMessage(t.errors[result.error]);
      setError(result.error);
      setFailures((n) => n + 1);
      if (
        result.error === 'review_conflict' ||
        result.error === 'review_not_found'
      )
        router.refresh();
    });
  }

  const action = (row: Row, nameId: string) =>
    row.claimedByMe ? (
      <Link
        className="admin-link-button"
        href={`/admin/reviews/placement/${row.attemptId}`}
        aria-describedby={nameId}
      >
        {q.open}
      </Link>
    ) : (
      <Button
        variant="filled"
        disabled={busy}
        aria-describedby={nameId}
        onClick={() => claim(row)}
      >
        {q.claim}
      </Button>
    );

  return (
    <Card
      className="admin-card admin-queue-card placement-review-queue"
      aria-labelledby={titleId}
    >
      <div className="admin-card-head">
        <AppIcon name="roadmap" />
        <h2 id={titleId}>{q.title}</h2>
      </div>
      {queue === null ? (
        <p className="alert" role="alert">
          {q.unavailable} <a href="">{q.reload}</a>
        </p>
      ) : (
        <>
          <p
            ref={resultRef}
            tabIndex={-1}
            className={message ? 'admin-result alert' : 'admin-result'}
            role="status"
            aria-live="polite"
          >
            {busy ? q.pending : message}
            {!busy && error === 'unauthenticated' && (
              <>
                {' '}
                <Link href="/login?next=%2Fadmin%2Freviews">{t.signIn}</Link>
              </>
            )}
          </p>
          {queue.reviews.length === 0 ? (
            <p>{q.empty}</p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table admin-queue-table">
                <caption className="visually-hidden">{q.caption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{q.attemptColumn}</th>
                    <th scope="col">{q.stageColumn}</th>
                    <th scope="col">{q.statusColumn}</th>
                    <th scope="col">{q.dueColumn}</th>
                    <th scope="col">{q.actionColumn}</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.reviews.map((row) => {
                    const nameId = `${id}-attempt-${row.attemptId}`;
                    const overdue = new Date(row.dueAt).getTime() < nowTime;
                    return (
                      <tr key={row.attemptId}>
                        <td data-label={q.attemptColumn} id={nameId}>
                          <bdi dir="ltr" className="mono" title={row.attemptId}>
                            {`${row.attemptId.slice(0, 8)}…`}
                          </bdi>
                        </td>
                        <td data-label={q.stageColumn}>
                          <bdi dir="ltr" className="mono">
                            {row.stageKey}
                          </bdi>
                        </td>
                        <td data-label={q.statusColumn}>
                          {q.states[row.state]}
                        </td>
                        <td data-label={q.dueColumn}>
                          <span>
                            <time dateTime={row.dueAt}>
                              {times.format(new Date(row.dueAt))}{' '}
                              <bdi>{t.review.utc}</bdi>
                            </time>
                            {overdue && (
                              <>
                                {' '}
                                <span className="admin-overdue">
                                  {q.overdue}
                                </span>
                              </>
                            )}
                          </span>
                        </td>
                        <td data-label={q.actionColumn}>
                          {action(row, nameId)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {queue.reviews.length >= queueMax && <p className="hint">{q.more}</p>}
        </>
      )}
    </Card>
  );
}
