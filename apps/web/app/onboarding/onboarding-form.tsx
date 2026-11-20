'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from 'react';
import {
  goalBounds,
  type ApiErrorKind,
  type SavedPreferences,
} from '../api-preferences';
import type { content } from '../content';
import type { Locale, Theme } from '../preferences';
import { saveOnboarding } from './actions';

const errorMessages = {
  invalid: 'saveInvalid',
  unauthenticated: 'saveUnauthenticated',
  unavailable: 'saveUnavailable',
  failed: 'saveFailed',
} as const;

function range(text: string, { min, max }: { min: number; max: number }) {
  return text.replace('{min}', String(min)).replace('{max}', String(max));
}

export function OnboardingForm({
  t,
  saved,
  locale,
  theme,
  timeZones,
}: {
  t: (typeof content)[Locale];
  saved: SavedPreferences;
  locale: Locale;
  theme: Theme;
  timeZones: string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [values, setValues] = useState({
    locale: saved.locale ?? locale,
    theme: saved.theme ?? theme,
    timeZone: saved.timeZone ?? '',
    dailyMinutesGoal: saved.dailyMinutesGoal?.toString() ?? '',
    dailyTasksGoal: saved.dailyTasksGoal?.toString() ?? '',
  });
  const [error, setError] = useState<ApiErrorKind | null>(null);
  const [done, setDone] = useState(false);
  const confirmation = useRef<HTMLDivElement>(null);

  // The browser's zone is only known on the client.
  useEffect(() => {
    if (saved.timeZone) return;
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (browserZone) {
      setValues((current) =>
        current.timeZone ? current : { ...current, timeZone: browserZone },
      );
    }
  }, [saved.timeZone]);
  useEffect(() => {
    if (done) confirmation.current?.focus();
  }, [done]);

  const zones =
    values.timeZone && !timeZones.includes(values.timeZone)
      ? [values.timeZone, ...timeZones]
      : timeZones;
  const set =
    (name: keyof typeof values) => (event: { target: { value: string } }) =>
      setValues((current) => ({ ...current, [name]: event.target.value }));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      // A failed call to the server action itself counts as a generic error.
      const result = await saveOnboarding({
        ...values,
        dailyMinutesGoal: Number(values.dailyMinutesGoal),
        dailyTasksGoal: Number(values.dailyTasksGoal),
      }).catch(() => ({ ok: false, error: 'failed' }) as const);
      if (result.ok) {
        setDone(true);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  if (done) {
    return (
      <div className="onboarding-done" ref={confirmation} tabIndex={-1}>
        <div className="alert" role="status">
          {t.onboardingSaved}
        </div>
        <div className="actions">
          <Link className="button" href="/roadmap">
            {t.goToRoadmap}
          </Link>
        </div>
      </div>
    );
  }
  return (
    <form className="onboarding-form" onSubmit={submit}>
      {error && (
        <div className="alert" role="alert">
          {t[errorMessages[error]]}
          {error === 'unauthenticated' && (
            <>
              {' '}
              <Link href="/login?next=/onboarding">{t.signIn}</Link>
            </>
          )}
        </div>
      )}
      <div className="field">
        <label htmlFor="onboarding-locale">{t.language}</label>
        <select
          id="onboarding-locale"
          value={values.locale}
          onChange={set('locale')}
        >
          <option value="en">English</option>
          <option value="ar">العربية</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="onboarding-theme">{t.theme}</label>
        <select
          id="onboarding-theme"
          value={values.theme}
          onChange={set('theme')}
        >
          <option value="light">{t.light}</option>
          <option value="dark">{t.dark}</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="onboarding-time-zone">{t.timeZone}</label>
        <select
          id="onboarding-time-zone"
          value={values.timeZone}
          onChange={set('timeZone')}
          required
        >
          <option value="" disabled>
            {t.chooseTimeZone}
          </option>
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="onboarding-minutes">{t.dailyMinutesGoal}</label>
        <input
          id="onboarding-minutes"
          type="number"
          inputMode="numeric"
          min={goalBounds.dailyMinutesGoal.min}
          max={goalBounds.dailyMinutesGoal.max}
          step={1}
          required
          aria-describedby="onboarding-minutes-hint"
          value={values.dailyMinutesGoal}
          onChange={set('dailyMinutesGoal')}
        />
        <p className="hint" id="onboarding-minutes-hint">
          {range(t.dailyMinutesHint, goalBounds.dailyMinutesGoal)}
        </p>
      </div>
      <div className="field">
        <label htmlFor="onboarding-tasks">{t.dailyTasksGoal}</label>
        <input
          id="onboarding-tasks"
          type="number"
          inputMode="numeric"
          min={goalBounds.dailyTasksGoal.min}
          max={goalBounds.dailyTasksGoal.max}
          step={1}
          required
          aria-describedby="onboarding-tasks-hint"
          value={values.dailyTasksGoal}
          onChange={set('dailyTasksGoal')}
        />
        <p className="hint" id="onboarding-tasks-hint">
          {range(t.dailyTasksHint, goalBounds.dailyTasksGoal)}
        </p>
      </div>
      <p className="visually-hidden" role="status">
        {pending ? t.saving : ''}
      </p>
      <div className="actions">
        <button className="button" type="submit" disabled={pending}>
          {pending ? t.savingButton : t.saveSettings}
        </button>
        <Link href="/roadmap">{t.skipForNow}</Link>
      </div>
    </form>
  );
}
