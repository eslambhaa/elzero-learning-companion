'use client';
import React from 'react';
import { useRouter } from 'next/navigation';
import { Banner } from '@elzero/ui';
import { reviewScheduleConfig } from '@elzero/shared';
import type { StudyError } from '../api-client';
import type { Locale } from '../preferences';
import { saveReviewAction } from './actions';
import { addCalendarDays, plannerText, reviewNoticeText } from './planner-copy';

// One spaced-review item's actions (#84c A26): mark it reviewed (one step on)
// or pick a new date from the API's today to today + 90. Each posts the step
// the item was read at, so a change made on another device answers 409 and
// the page shows the latest. Buttons are disabled while a request runs.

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
  const latest = addCalendarDays(today, reviewScheduleConfig.rescheduleMaxDays);
  const start = dueOn < today ? today : dueOn > latest ? latest : dueOn;
  const [open, setOpen] = React.useState(false);
  const [date, setDate] = React.useState(start);
  const [notice, setNotice] = React.useState<StudyError | null>(null);
  const [pending, startTransition] = React.useTransition();
  const panelId = `planner-review-panel-${index}`;
  const dateId = `planner-review-date-${index}`;

  const send = (
    action:
      | { action: 'reviewed'; step: number }
      | { action: 'reschedule'; step: number; dueOn: string },
  ) =>
    startTransition(async () => {
      const result = await saveReviewAction(lessonKey, action);
      setNotice(result.error);
      if (result.error === null) {
        setOpen(false);
        router.refresh();
      } else if (result.error === 'conflict' || result.error === 'notFound')
        router.refresh();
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
