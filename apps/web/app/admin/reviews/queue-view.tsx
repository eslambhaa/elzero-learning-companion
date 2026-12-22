'use client';

import type {
  GradingQueueResponse,
  QueueAssignment,
  QueueCheck,
  QueueReview,
} from '@elzero/shared';
import { AppIcon, Button, Card } from '@elzero/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import type { ReviewError } from '../../api-client';
import type { Locale } from '../../preferences';
import { adminReviewsCopy, type ReviewsCopy } from '../reviews-copy';

export type QueueActionResult =
  { ok: true; reviewId: string } | { ok: false; error: ReviewError };
export type QueueActions = {
  claim: (reviewId: string) => Promise<QueueActionResult>;
  startCheck: (jobId: string) => Promise<QueueActionResult>;
};

const formatters = (locale: Locale) => ({
  times: new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  }),
  numbers: new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en'),
});

// The assignment title in the UI language, else the other one, else the
// key (an ltr identifier).
export function AssignmentName({
  locale,
  assignment,
  withKey = false,
}: {
  locale: Locale;
  assignment: QueueAssignment;
  /** Follows the title with the key, so rows with the same title differ. */
  withKey?: boolean;
}) {
  const title =
    locale === 'ar'
      ? (assignment.titleAr ?? assignment.titleEn)
      : (assignment.titleEn ?? assignment.titleAr);
  if (title && withKey)
    return (
      <>
        <bdi dir="auto">{title}</bdi>{' '}
        <bdi dir="ltr" className="mono">
          {assignment.key}
        </bdi>
      </>
    );
  if (title) return <bdi dir="auto">{title}</bdi>;
  return (
    <bdi dir="ltr" className="mono">
      {assignment.key}
    </bdi>
  );
}

// A review id cut to its first 8 characters, the full id in the title.
export function ShortId({ id }: { id: string }) {
  return (
    <bdi dir="ltr" className="mono" title={id}>
      {`${id.slice(0, 8)}…`}
    </bdi>
  );
}

function Time({
  value,
  t,
  times,
}: {
  value: string;
  t: ReviewsCopy;
  times: Intl.DateTimeFormat;
}) {
  return (
    <time dateTime={value}>
      {times.format(new Date(value))} <bdi>{t.utc}</bdi>
    </time>
  );
}

// /admin/reviews (#37, 37b): the reviews a reviewer can work on and the
// automated checks that stopped, as GET /v1/review-queue sends them. A
// table on wide screens, stacked cards at narrow widths (styles.css). The
// learner is never shown (question 2). Every action is decided again by the
// API and the database; a conflict reloads the list.
export function ReviewQueueView({
  locale,
  queue,
  actions,
  now,
}: {
  locale: Locale;
  queue: GradingQueueResponse | null;
  actions: QueueActions;
  // The time the page was rendered, for the Overdue label.
  now: Date | number;
}) {
  const t = adminReviewsCopy[locale];
  const q = t.queue;
  const id = useId();
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [message, setMessage] = useState('');
  const [error, setError] = useState<ReviewError | null>(null);
  // Bumped on every failed action: the pressed button was disabled (and its
  // row may be gone after a refresh), so focus moves to the result.
  const [failures, setFailures] = useState(0);
  const resultRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (failures > 0) resultRef.current?.focus();
  }, [failures]);
  const { times, numbers } = formatters(locale);
  const nowTime = new Date(now).getTime();

  if (!queue)
    return (
      <p className="alert" role="alert">
        {t.errors.unavailable} <a href="">{t.reload}</a>
      </p>
    );

  function run(action: () => Promise<QueueActionResult>) {
    setMessage('');
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        router.push(`/admin/reviews/${result.reviewId}`);
        return;
      }
      // Here invalid_request means no approved rubric, not a scoring error.
      setMessage(
        result.error === 'invalid_request'
          ? q.notReady
          : t.errors[result.error],
      );
      setError(result.error);
      setFailures((n) => n + 1);
      // Someone else took it, or it is gone: show the list as it is now.
      if (
        result.error === 'review_conflict' ||
        result.error === 'review_not_found'
      )
        router.refresh();
    });
  }

  const reviewAction = (review: QueueReview, nameId: string) => {
    if (review.claim === 'other')
      return <span className="hint">{q.claimedByOther}</span>;
    if (review.claim === 'self')
      return (
        <Link
          className="admin-link-button"
          href={`/admin/reviews/${review.id}`}
          aria-describedby={nameId}
        >
          {q.continue}
        </Link>
      );
    return (
      <Button
        variant="filled"
        disabled={busy}
        aria-describedby={nameId}
        onClick={() => run(() => actions.claim(review.id))}
      >
        {q.claim}
      </Button>
    );
  };

  const checkRow = (check: QueueCheck) => {
    const nameId = `${id}-check-${check.jobId}`;
    return (
      <tr key={check.jobId}>
        <td data-label={q.assignmentColumn} id={nameId}>
          <AssignmentName
            locale={locale}
            assignment={check.assignment}
            withKey
          />
        </td>
        <td data-label={q.attemptsColumn}>
          {numbers.format(check.attemptCount)}
        </td>
        <td data-label={q.waitingColumn}>
          <Time value={check.waitingSince} t={t} times={times} />
        </td>
        <td data-label={q.actionColumn}>
          <Button
            variant="filled"
            disabled={busy}
            aria-describedby={nameId}
            onClick={() => run(() => actions.startCheck(check.jobId))}
          >
            {q.start}
          </Button>
        </td>
      </tr>
    );
  };

  return (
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

      <Card
        className="admin-card admin-queue-card"
        aria-labelledby={`${id}-reviews`}
      >
        <div className="admin-card-head">
          <AppIcon name="user" />
          <h2 id={`${id}-reviews`}>{q.reviewsTitle}</h2>
        </div>
        {queue.reviews.length === 0 ? (
          <p>{q.noReviews}</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table admin-queue-table">
              <caption className="visually-hidden">{q.reviewsCaption}</caption>
              <thead>
                <tr>
                  <th scope="col">{q.reviewColumn}</th>
                  <th scope="col">{q.assignmentColumn}</th>
                  <th scope="col">{q.typeColumn}</th>
                  <th scope="col">{q.statusColumn}</th>
                  <th scope="col">{q.dueColumn}</th>
                  <th scope="col">{q.actionColumn}</th>
                </tr>
              </thead>
              <tbody>
                {queue.reviews.map((review) => {
                  const nameId = `${id}-review-${review.id}`;
                  const overdue = new Date(review.dueAt).getTime() < nowTime;
                  return (
                    <tr key={review.id}>
                      <td data-label={q.reviewColumn}>
                        <ShortId id={review.id} />
                      </td>
                      <td data-label={q.assignmentColumn} id={nameId}>
                        <AssignmentName
                          locale={locale}
                          assignment={review.assignment}
                          withKey
                        />
                      </td>
                      <td data-label={q.typeColumn}>
                        {t.types[review.reason]}
                      </td>
                      <td data-label={q.statusColumn}>
                        {t.states[review.state]}
                      </td>
                      <td data-label={q.dueColumn}>
                        {/* One grid item at narrow widths, so the label
                            stays beside the date. */}
                        <span>
                          <Time value={review.dueAt} t={t} times={times} />
                          {overdue && (
                            <>
                              {' '}
                              <span className="admin-overdue">{q.overdue}</span>
                            </>
                          )}
                        </span>
                      </td>
                      <td data-label={q.actionColumn}>
                        {reviewAction(review, nameId)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {queue.reviewsMore && <p className="hint">{q.more}</p>}
      </Card>

      <Card
        className="admin-card admin-queue-card"
        aria-labelledby={`${id}-checks`}
      >
        <div className="admin-card-head">
          <AppIcon name="warn" />
          <h2 id={`${id}-checks`}>{q.checksTitle}</h2>
        </div>
        {queue.checks.length === 0 ? (
          <p>{q.noChecks}</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table admin-queue-table">
              <caption className="visually-hidden">{q.checksCaption}</caption>
              <thead>
                <tr>
                  <th scope="col">{q.assignmentColumn}</th>
                  <th scope="col">{q.attemptsColumn}</th>
                  <th scope="col">{q.waitingColumn}</th>
                  <th scope="col">{q.actionColumn}</th>
                </tr>
              </thead>
              <tbody>{queue.checks.map(checkRow)}</tbody>
            </table>
          </div>
        )}
        {queue.checksMore && <p className="hint">{q.more}</p>}
      </Card>
    </>
  );
}
