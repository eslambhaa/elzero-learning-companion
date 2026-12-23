'use client';
import React from 'react';
import { useRouter } from 'next/navigation';
import { Banner } from '@elzero/ui';
import { reviewScheduleConfig } from '@elzero/shared';
import type { StudyError } from '../api-client';
import type { Locale } from '../preferences';
import { saveReviewAction } from './actions';
import {
  addCalendarDays,
  plannerText,
  focusWhenIdle,
  reviewNoticeText,
  reviewOutcome,
} from './planner-copy';

// One spaced-review item's actions (#84c A26): mark it reviewed (one step on)
// or pick a new date from the API's today to today + 90. Each posts the step
// the item was read at, so a change made on another device answers 409 and
// the page shows the latest. Buttons are disabled while a request runs.
//
// A 404 means the lesson has left the review list, so the refresh removes
// its item and this island with it. That notice is therefore shown by
// ReviewNotices, a status region at the card level that keeps it across the
// refresh (until the next review action).

type GoneNotice = { title: string } | null;
const ReviewNoticeContext = React.createContext<
  ((notice: GoneNotice) => void) | null
>(null);

/** The 404 notice, naming the lesson, since its item is no longer shown. */
export function GoneNoticeLine({
  locale,
  title,
}: {
  locale: Locale;
  title: string;
}) {
  return (
    <p className="hint">
      <bdi>{title}</bdi>
      {': '}
      {reviewNoticeText(locale, 'notFound')}
    </p>
  );
}

/** The review card's status region for notices that outlive their item. */
export function ReviewNotices({
  locale,
  children,
}: {
  locale: Locale;
  children: React.ReactNode;
}) {
  const [gone, setGone] = React.useState<GoneNotice>(null);
  return (
    <ReviewNoticeContext.Provider value={setGone}>
      {children}
      <div className="planner-review-status" role="status">
        {gone && <GoneNoticeLine locale={locale} title={gone.title} />}
      </div>
    </ReviewNoticeContext.Provider>
  );
}

export function ReviewActions({
  locale,
  lessonKey,
  title,
  step,
  dueOn,
  today,
  index,
}: {
  locale: Locale;
  lessonKey: string;
  title: string;
  step: number;
  dueOn: string;
  today: string;
  index: number;
}) {
  const t = plannerText[locale];
  const router = useRouter();
  const setGone = React.useContext(ReviewNoticeContext);
  const toggleRef = React.useRef<HTMLButtonElement>(null);
  // Set when a new date is saved; the effect below moves focus once the
  // transition has ended and the toggle is enabled again.
  const focusAfter = React.useRef(false);
  const latest = addCalendarDays(today, reviewScheduleConfig.rescheduleMaxDays);
  const start = dueOn < today ? today : dueOn > latest ? latest : dueOn;
  const [open, setOpen] = React.useState(false);
  const [date, setDate] = React.useState(start);
  const [notice, setNotice] = React.useState<StudyError | null>(null);
  const [pending, startTransition] = React.useTransition();
  // focus() on a disabled button does nothing, and the toggle is disabled
  // while the request runs, so focus moves after pending turns false.
  React.useEffect(() => {
    focusWhenIdle(pending, focusAfter, toggleRef.current);
  }, [pending]);
  const panelId = `planner-review-panel-${index}`;
  const dateId = `planner-review-date-${index}`;

  const send = (
    action:
      | { action: 'reviewed'; step: number }
      | { action: 'reschedule'; step: number; dueOn: string },
  ) =>
    startTransition(async () => {
      setGone?.(null);
      const result = await saveReviewAction(lessonKey, action);
      const outcome = reviewOutcome(result.error, action.action);
      // The item leaves the list on a 404, so the card shows that notice
      // (the item keeps it only outside a ReviewNotices region).
      const toCard = outcome.cardGone && setGone !== null;
      if (toCard) setGone({ title });
      setNotice(toCard ? null : result.error);
      if (outcome.closePanel) setOpen(false);
      // The date panel closes under its Save button: focus goes back to the
      // toggle, as the week form does, once the toggle is enabled again.
      if (outcome.focusToggle) focusAfter.current = true;
      // 'conflict' and 'notFound' refresh to show the latest list.
      if (outcome.refresh) router.refresh();
    });

  const hiddenTitle = (
    <span className="visually-hidden">
      : <bdi>{title}</bdi>
    </span>
  );
  return (
    <div className="planner-review-actions">
      <div className="planner-review-buttons">
        <button
          type="button"
          className="ui-button ui-button-tonal"
          disabled={pending}
          onClick={() => send({ action: 'reviewed', step })}
        >
          {t.markReviewed}
          {hiddenTitle}
        </button>
        <button
          ref={toggleRef}
          type="button"
          className="ui-button ui-button-text"
          disabled={pending}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(!open)}
        >
          {t.changeDate}
          {hiddenTitle}
        </button>
      </div>
      <div id={panelId} className="planner-review-date" hidden={!open}>
        <label htmlFor={dateId}>{t.newDate}</label>
        <input
          id={dateId}
          type="date"
          min={today}
          max={latest}
          value={date}
          required
          onChange={(event) => setDate(event.target.value)}
        />
        <button
          type="button"
          className="ui-button ui-button-filled"
          disabled={pending || date < today || date > latest}
          onClick={() => send({ action: 'reschedule', step, dueOn: date })}
        >
          {t.save}
        </button>
      </div>
      {notice === 'conflict' || notice === 'notFound' ? (
        <p className="hint" role="status">
          {reviewNoticeText(locale, notice)}
        </p>
      ) : (
        notice && (
          <Banner tone="warning">{reviewNoticeText(locale, notice)}</Banner>
        )
      )}
    </div>
  );
}
