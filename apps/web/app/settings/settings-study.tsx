'use client';
import { useRef, useState, useTransition, type FormEvent } from 'react';
import { unstable_rethrow, useRouter } from 'next/navigation';
import { Button } from '@elzero/ui';
import { goalBounds } from '../api-preferences';
import type { Locale } from '../preferences';
import {
  formatNumber,
  goalFields,
  saveErrorText,
  settingsText,
  studyForm,
  studyPatch,
  type GoalField,
  type StudyForm,
  type StudyPatch,
  type StudyValues,
} from './settings-copy';

// The study preferences form (#85a): the time zone and the two daily goals,
// saved through the server action with only the fields that changed. It is
// shown only when the saved values were read, so nothing guessed can
// overwrite them; an emptied goal is not sent, since the API cannot clear it.

type StudyResult =
  { ok: true; data: StudyValues } | { ok: false; error: string };
export type SaveStudy = (patch: StudyPatch) => Promise<StudyResult>;

const ids = {
  zone: 'settings-time-zone',
  zoneHint: 'settings-time-zone-hint',
  dailyMinutesGoal: 'settings-minutes-goal',
  dailyTasksGoal: 'settings-tasks-goal',
} as const;
const pick = (values: StudyValues): StudyValues => ({
  timeZone: values.timeZone,
  dailyMinutesGoal: values.dailyMinutesGoal,
  dailyTasksGoal: values.dailyTasksGoal,
});
const same = (a: StudyValues, b: StudyValues) =>
  a.timeZone === b.timeZone &&
  a.dailyMinutesGoal === b.dailyMinutesGoal &&
  a.dailyTasksGoal === b.dailyTasksGoal;
/** A goal field is fine when empty or a whole number within its bounds. */
const goalOk = (field: GoalField, raw: string) => {
  const value = raw.trim();
  if (value === '') return true;
  if (!/^\d+$/.test(value)) return false;
  const n = Number(value);
  return n >= goalBounds[field].min && n <= goalBounds[field].max;
};

export function SettingsStudy({
  locale,
  initial,
  timeZones,
  study,
}: {
  locale: Locale;
  initial: StudyValues;
  timeZones: readonly string[];
  study: SaveStudy;
}) {
  const t = settingsText[locale];
  const router = useRouter();
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(() => pick(initial));
  const [form, setForm] = useState<StudyForm>(() => studyForm(initial));
  // A later server render with other saved values replaces the form; one
  // with the same values (after a theme change, say) keeps unsaved edits.
  const [given, setGiven] = useState(initial);
  if (given !== initial) {
    setGiven(initial);
    if (!same(pick(initial), saved)) {
      setSaved(pick(initial));
      setForm(studyForm(initial));
    }
  }
  const [invalid, setInvalid] = useState<Partial<Record<GoalField, true>>>({});
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const running = useRef(false);

  // The saved zone stays choosable even if this browser's list lacks it.
  const zones =
    saved.timeZone && !timeZones.includes(saved.timeZone)
      ? [saved.timeZone, ...timeZones]
      : timeZones;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (running.current) return;
    setStatus('');
    setFailure(null);
    const wrong: Partial<Record<GoalField, true>> = {};
    for (const field of goalFields)
      if (!goalOk(field, form[field])) wrong[field] = true;
    setInvalid(wrong);
    if (Object.keys(wrong).length > 0) return;
    const patch = studyPatch(saved, form);
    if (Object.keys(patch).length === 0) {
      setStatus(t.noChanges);
      return;
    }
    running.current = true;
    start(async () => {
      let result: StudyResult;
      try {
        result = await study(patch);
      } catch (error) {
        unstable_rethrow(error);
        result = { ok: false, error: 'failed' };
      }
      running.current = false;
      if (!result.ok) {
        setFailure(result.error);
        return;
      }
      const next = pick(result.data);
      setSaved(next);
      setForm(studyForm(next));
      setStatus(t.studySaved);
      router.refresh();
    });
  };

  const goal = (field: GoalField, label: string, unit: string) => {
    const bounds = goalBounds[field];
    const hint = `${ids[field]}-hint`;
    const unset = `${ids[field]}-unset`;
    const wrong = `${ids[field]}-error`;
    return (
      <div className="settings-field">
        <label htmlFor={ids[field]}>{label}</label>
        <input
          id={ids[field]}
          type="number"
          inputMode="numeric"
          min={bounds.min}
          max={bounds.max}
          step={1}
          value={form[field]}
          aria-invalid={invalid[field] || undefined}
          aria-describedby={[
            hint,
            saved[field] === null ? unset : null,
            invalid[field] ? wrong : null,
          ]
            .filter(Boolean)
            .join(' ')}
          onChange={(event) => {
            const value = event.target.value;
            setForm((current) => ({ ...current, [field]: value }));
          }}
        />
        <p id={hint} className="settings-row-hint">
          {t.from} <bdi>{formatNumber(locale, bounds.min)}</bdi> {t.to}{' '}
          <bdi>{formatNumber(locale, bounds.max)}</bdi> {unit}
        </p>
        {saved[field] === null && (
          <p id={unset} className="settings-row-hint">
            {t.notSetNow}
          </p>
        )}
        {invalid[field] && (
          <p id={wrong} className="settings-error" role="alert">
            {t.goalInvalid}
          </p>
        )}
      </div>
    );
  };

  return (
    <form className="settings-form" noValidate onSubmit={submit}>
      <div className="settings-field">
        <label htmlFor={ids.zone}>{t.zone}</label>
        <select
          id={ids.zone}
          className="settings-time-zone"
          dir="ltr"
          value={form.timeZone}
          aria-describedby={ids.zoneHint}
          onChange={(event) => {
            const value = event.target.value;
            setForm((current) => ({ ...current, timeZone: value }));
          }}
        >
          {saved.timeZone === null && <option value="">{t.notSet}</option>}
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
        <p id={ids.zoneHint} className="settings-row-hint">
          {t.zoneHint}
        </p>
      </div>
      {goal('dailyMinutesGoal', t.minutes, t.minutesUnit)}
      {goal('dailyTasksGoal', t.tasks, t.tasksUnit)}
      {failure && (
        <p className="settings-error" role="alert">
          {saveErrorText(locale, failure)}
        </p>
      )}
      <div className="settings-actions">
        <Button
          type="submit"
          variant="filled"
          aria-busy={pending || undefined}
          aria-disabled={pending || undefined}
        >
          {t.save}
        </Button>
        <p className="settings-status" role="status">
          {status}
        </p>
      </div>
    </form>
  );
}
