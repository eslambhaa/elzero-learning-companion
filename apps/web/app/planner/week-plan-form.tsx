'use client';
import React from 'react';
import { useRouter } from 'next/navigation';
import { Banner } from '@elzero/ui';
import { weekPlanConfig, type WeekResponse } from '@elzero/shared';
import type { StudyError } from '../api-client';
import type { Locale } from '../preferences';
import { saveWeekPlanAction } from './actions';
import {
  isoMinutes,
  plannerText,
  weekdayText,
  weekPlanErrors,
  weekPlanValues,
  writeErrorText,
} from './planner-copy';

// The week plan card's head, its days (rendered on the server and passed in
// as children) and the edit form (#84c A24). The form opens from the head's
// toggle, checks each field as weekPlanPutSchema does, and saves only when it
// is submitted: no autosave. On success the page refreshes, the form closes
// and focus returns to the toggle; on an error the values are kept.

const formId = 'planner-week-plan-form';
const fieldId = (i: number) => `planner-week-plan-day-${i}`;

export function WeekPlanForm({
  locale,
  titleId,
  icon,
  week,
  children,
}: {
  locale: Locale;
  titleId: string;
  icon: React.ReactNode;
  week: WeekResponse;
  children: React.ReactNode;
}) {
  const t = plannerText[locale];
  const router = useRouter();
  const toggleRef = React.useRef<HTMLButtonElement>(null);
  const [open, setOpen] = React.useState(false);
  const [values, setValues] = React.useState(() => weekPlanValues(week));
  const [errors, setErrors] = React.useState<('invalid' | null)[]>([]);
  const [notice, setNotice] = React.useState<StudyError | null>(null);
  const [pending, startTransition] = React.useTransition();

  const close = () => {
    setOpen(false);
    setErrors([]);
    setNotice(null);
    toggleRef.current?.focus();
  };
  const toggle = () => {
    if (open) return close();
    setValues(weekPlanValues(week));
    setErrors([]);
    setNotice(null);
    setOpen(true);
  };
  // Success refreshes the page and closes the form; an error keeps the values.
  const finish = (error: StudyError | null) => {
    if (error) return setNotice(error);
    router.refresh();
    close();
  };
  const save = (minutes: number[]) =>
    startTransition(async () => {
      finish((await saveWeekPlanAction(minutes)).error);
    });
  // "Use my daily goal" removes the week plan.
  const resetToDailyGoal = () =>
    startTransition(async () => {
      finish((await saveWeekPlanAction(null)).error);
    });
  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const found = weekPlanErrors(values);
    setErrors(found);
    const first = found.findIndex((error) => error !== null);
    if (first >= 0) {
      document.getElementById(fieldId(first))?.focus();
      return;
    }
    save(isoMinutes(week, values));
  };

  return (
    <>
      <div className="habits-card-head dashboard-card-head">
        <div className="habits-card-title">
          {icon}
          <h2 id={titleId}>{t.weekPlanTitle}</h2>
        </div>
        <button
          ref={toggleRef}
          type="button"
          className="ui-button ui-button-outlined planner-week-plan-toggle"
          aria-expanded={open}
          aria-controls={formId}
          onClick={toggle}
        >
          {t.editWeek}
        </button>
      </div>
      {children}
      <form
        id={formId}
        className="planner-week-plan-form"
        hidden={!open}
        noValidate
        onSubmit={onSubmit}
      >
        <div className="planner-week-plan-fields">
          {week.days.map((day, i) => {
            const invalid = errors[i] === 'invalid';
            return (
              <div className="planner-week-plan-field" key={day.date}>
                <label htmlFor={fieldId(i)}>
                  {weekdayText(locale, day.date, 'long')}
                </label>
                <input
                  id={fieldId(i)}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={weekPlanConfig.maxDayMinutes}
                  step={weekPlanConfig.minuteStep}
                  value={values[i] ?? ''}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? `${fieldId(i)}-error` : undefined}
                  onChange={(event) => {
                    const next = [...values];
                    next[i] = event.target.value;
                    setValues(next);
                  }}
                />
                {invalid && (
                  <p id={`${fieldId(i)}-error`} className="planner-field-error">
                    {t.fieldError}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        {notice && (
          <Banner tone="warning">{writeErrorText(locale, notice)}</Banner>
        )}
        <div className="planner-week-plan-buttons">
          <button
            type="submit"
            className="ui-button ui-button-filled"
            disabled={pending}
          >
            {t.save}
          </button>
          {week.plan === 'week_plan' && (
            <button
              type="button"
              className="ui-button ui-button-tonal"
              disabled={pending}
              onClick={() => resetToDailyGoal()}
            >
              {t.useDaily}
            </button>
          )}
          <button
            type="button"
            className="ui-button ui-button-text"
            disabled={pending}
            onClick={close}
          >
            {t.cancel}
          </button>
        </div>
      </form>
    </>
  );
}
