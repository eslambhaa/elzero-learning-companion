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
import { PublicIcon } from '../public-icon';
import { timeZoneLabel } from '../time-zone-label';
import { saveOnboarding } from './actions';

const errorMessages = {
  invalid: 'saveInvalid',
  unauthenticated: 'saveUnauthenticated',
  unavailable: 'saveUnavailable',
  failed: 'saveFailed',
} as const;

// 'Africa/Cairo (UTC+02:00)' keeps its closing parenthesis on the right in
// an Arabic page: left-to-right isolate (LRI ... PDI).
const isolateLtr = (text: string) => `\u2066${text}\u2069`;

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
  const [step, setStep] = useState(1);
  const stepHeading = useRef<HTMLHeadingElement>(null);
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
  // The offset is read on the client only, so server and browser markup match.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);

  const zones =
    values.timeZone && !timeZones.includes(values.timeZone)
      ? [values.timeZone, ...timeZones]
      : timeZones;
  const set =
    (name: keyof typeof values) => (event: { target: { value: string } }) =>
      setValues((current) => ({ ...current, [name]: event.target.value }));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step < 3) {
      setStep(step + 1);
      requestAnimationFrame(() => stepHeading.current?.focus());
      return;
    }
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
      <ol className="wizard-steps">
        {(locale === 'ar'
          ? ['التفضيلات', 'الأهداف', 'البداية']
          : ['Preferences', 'Goals', 'Start']
        ).map((label, index) => (
          <li
            key={label}
            aria-current={step === index + 1 ? 'step' : undefined}
          >
            <span className="step-number">{index + 1}</span> {label}
          </li>
        ))}
      </ol>
      <span className="wizard-caption">
        {locale === 'ar' ? `الخطوة ${step} من 3` : `Step ${step} of 3`}
      </span>
      <h2 ref={stepHeading} tabIndex={-1}>
        {
          (locale === 'ar'
            ? ['اضبط تفضيلاتك', 'حدد أهدافك اليومية', 'ابدأ من البداية']
            : ['Set your preferences', 'Set your daily goals', 'Start fresh'])[
            step - 1
          ]
        }
      </h2>
      <p className="wizard-description">
        {
          (locale === 'ar'
            ? [
                'اختر اللغة والمظهر والمنطقة الزمنية المناسبة لك.',
                'حدد وقتك وعدد المهام المناسبين ليومك.',
                'احفظ تفضيلاتك وتابع إلى خارطة التعلم.',
              ]
            : [
                'Choose your language, appearance and time zone.',
                'Choose the time and number of tasks that fit your day.',
                'Save your preferences and continue to the roadmap.',
              ])[step - 1]
        }
      </p>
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
      {step === 1 && (
        <>
          <p className="hint">
            {locale === 'ar'
              ? 'تُطبق اللغة والمظهر بعد حفظ الإعدادات في الخطوة الأخيرة.'
              : 'Language and appearance apply after you save in the final step.'}
          </p>
          <div className="wizard-preferences">
            <fieldset className="field wizard-choice">
              <legend>
                <span
                  className="design-icon design-icon-wizard-language"
                  aria-hidden="true"
                />{' '}
                {t.language}
              </legend>
              <div className="wizard-segments">
                {(['ar', 'en'] as const).map((option) => (
                  <label key={option}>
                    <input
                      type="radio"
                      name="locale"
                      value={option}
                      checked={values.locale === option}
                      onChange={set('locale')}
                    />
                    {/* Each option reads in its own direction (#89). */}
                    <span lang={option} dir={option === 'ar' ? 'rtl' : 'ltr'}>
                      {option === 'ar' ? 'العربية (RTL)' : 'English (LTR)'}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="field wizard-choice">
              <legend>
                <span
                  className="design-icon design-icon-wizard-theme"
                  aria-hidden="true"
                />{' '}
                {t.theme}
              </legend>
              <div className="wizard-segments">
                {(['light', 'dark'] as const).map((option) => (
                  <label key={option}>
                    <input
                      type="radio"
                      name="theme"
                      value={option}
                      checked={values.theme === option}
                      onChange={set('theme')}
                    />
                    <span>
                      <span
                        className={`design-icon design-icon-theme-${option}`}
                        aria-hidden="true"
                      />
                      {option === 'light' ? t.light : t.dark}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="field">
              <label htmlFor="onboarding-time-zone">
                <span
                  className="design-icon design-icon-wizard-zone"
                  aria-hidden="true"
                />{' '}
                {t.timeZone}
              </label>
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
                    {now && zone === values.timeZone
                      ? isolateLtr(timeZoneLabel(zone, now))
                      : zone}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </>
      )}
      {step === 2 && (
        <>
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
        </>
      )}
      {step === 3 && (
        <div className="wizard-paths">
          {(locale === 'ar'
            ? [
                [
                  'بداية جديدة',
                  'تابع إلى خارطة التعلم بعد حفظ إعداداتك.',
                  'المسار المتاح',
                ],
                [
                  'اختبار تحديد المستوى',
                  'متاح لمرحلة HTML. ابدأه من صفحة المرحلة بعد حفظ إعداداتك.',
                  'مرحلة HTML',
                ],
                [
                  'تسجيل تعلم سابق',
                  'غير متاح حاليًا ولا يمنح تقدمًا أو نقاطًا.',
                  'غير متاح',
                ],
              ]
            : [
                [
                  'Fresh start',
                  'Continue to the roadmap after saving your settings.',
                  'Available path',
                ],
                [
                  'Placement test',
                  'Available for the HTML stage. Start it from the stage page after saving your settings.',
                  'HTML stage',
                ],
                [
                  'Record prior learning',
                  'Not available yet; grants no progress or XP.',
                  'Unavailable',
                ],
              ]
          ).map(([title, description, badge], index) => (
            <article
              className={index === 0 ? 'wizard-path available' : 'wizard-path'}
              key={title}
            >
              <span className="path-icon">
                <PublicIcon
                  name={(['book', 'shield', 'lock'] as const)[index]}
                />
              </span>
              <div>
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
              <span className="path-badge">{badge}</span>
            </article>
          ))}
        </div>
      )}
      <p className="visually-hidden" role="status">
        {pending ? t.saving : ''}
      </p>
      <div className="actions">
        <button
          type="button"
          disabled={step === 1 || pending}
          onClick={() => {
            setStep(step - 1);
            requestAnimationFrame(() => stepHeading.current?.focus());
          }}
        >
          {locale === 'ar' ? 'السابق' : 'Back'}
        </button>
        <Link className="wizard-skip" href="/roadmap">
          {t.skipForNow}
        </Link>
        <button className="button" type="submit" disabled={pending}>
          {pending
            ? t.savingButton
            : step === 3
              ? t.saveSettings
              : locale === 'ar'
                ? 'التالي'
                : 'Next'}
        </button>
      </div>
    </form>
  );
}
