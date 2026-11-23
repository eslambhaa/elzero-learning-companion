'use client';
import React from 'react';
import { Banner, Button, Card, ProgressBar, StatusBadge } from '@elzero/ui';
import {
  studyTimerConfig,
  type StudySessionAction,
  type StudyTodayResponse,
} from '@elzero/shared';
import type { StudyError, StudyResult } from '../api-client';
import type { Locale } from '../preferences';
import {
  displaySeconds,
  formatClock,
  plannerStatus,
  shouldAutoPause,
  type PlannerStatus,
} from '../planner-timer';

type Today = StudyResult<StudyTodayResponse>;
type ActionResult = { error: StudyError | null; today: Today | null };

// The server actions in ./actions, passed down by the page.
export type PlannerActions = {
  start: (key: unknown) => Promise<ActionResult>;
  send: (id: unknown, action: unknown) => Promise<ActionResult>;
  reload: () => Promise<Today>;
};

const text = {
  en: {
    title: 'Planner',
    timer: 'Focus timer',
    start: 'Start focus',
    pause: 'Pause',
    resume: 'Resume',
    end: 'End session',
    elapsed: 'Focus time this session',
    idle: 'No session running. Start one when you begin studying.',
    today: 'Today',
    minutes: 'Study minutes',
    tasks: 'Tasks completed',
    of: 'of',
    noGoal: 'No goal set',
    status: {
      paused: 'Paused',
      goal_met: 'Goal met',
      behind: 'Behind',
      on_track: 'On track',
      no_plan: 'No plan yet',
    },
    noPlan:
      'Set your daily minutes and tasks goals during onboarding to track them here.',
    estimate:
      'Study time is an estimate. It is not evidence of learning and earns no XP.',
    autoPause:
      'The timer pauses when this page is hidden for more than a minute. Resume it yourself when you are back.',
    login: 'Sign in to use the planner.',
    unavailable: 'The planner service is unavailable.',
    error: 'The planner could not be loaded.',
    failed: 'That did not work. Try again.',
    conflict:
      'A session is already active in another tab or device. It is shown here now.',
    rateLimited: 'Too many changes. Wait a moment and try again.',
    retry: 'Try again',
  },
  ar: {
    title: 'المخطط',
    timer: 'مؤقت التركيز',
    start: 'ابدأ التركيز',
    pause: 'إيقاف مؤقت',
    resume: 'استئناف',
    end: 'إنهاء الجلسة',
    elapsed: 'وقت التركيز في هذه الجلسة',
    idle: 'لا توجد جلسة جارية. ابدأ جلسة عندما تبدأ المذاكرة.',
    today: 'اليوم',
    minutes: 'دقائق المذاكرة',
    tasks: 'المهام المكتملة',
    of: 'من',
    noGoal: 'لم تحدد هدفًا',
    status: {
      paused: 'متوقف مؤقتًا',
      goal_met: 'تحقق الهدف',
      behind: 'متأخر عن الخطة',
      on_track: 'على المسار',
      no_plan: 'لا توجد خطة بعد',
    },
    noPlan: 'حدّد هدفك اليومي من الدقائق والمهام أثناء الإعداد لتتابعه هنا.',
    estimate:
      'وقت المذاكرة تقديري، وليس دليلًا على التعلم ولا يمنح أي نقاط خبرة (XP).',
    autoPause:
      'يتوقف المؤقت مؤقتًا إذا ظلت هذه الصفحة مخفية أكثر من دقيقة. استأنفه بنفسك عند عودتك.',
    login: 'سجّل الدخول لاستخدام المخطط.',
    unavailable: 'خدمة المخطط غير متاحة.',
    error: 'تعذّر تحميل المخطط.',
    failed: 'لم تنجح العملية. حاول مرة أخرى.',
    conflict: 'توجد جلسة نشطة في تبويب أو جهاز آخر، وتظهر هنا الآن.',
    rateLimited: 'تغييرات كثيرة. انتظر لحظة ثم حاول مرة أخرى.',
    retry: 'إعادة المحاولة',
  },
};

const tones: Record<
  PlannerStatus | 'no_plan',
  'neutral' | 'info' | 'success' | 'warning'
> = {
  paused: 'neutral',
  goal_met: 'success',
  behind: 'warning',
  on_track: 'info',
  no_plan: 'neutral',
};

const percent = (value: number, goal: number | null) =>
  goal ? (value * 100) / goal : 0;
const refreshMs = 60_000;

export function PlannerView({
  locale,
  initial,
  actions,
}: {
  locale: Locale;
  initial: Today;
  actions: PlannerActions;
}) {
  const t = text[locale];
  const [today, setToday] = React.useState<Today>(initial);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<StudyError | null>(null);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const session = today.ok ? today.data.session : null;
  const running = session?.state === 'running';

  // The latest session for the visibility handlers.
  const sessionRef = React.useRef(session);
  sessionRef.current = session;
  const hiddenAt = React.useRef<number | null>(null);
  const autoPauseTimer = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const apply = React.useCallback((result: ActionResult) => {
    if (result.today) setToday(result.today);
    setNotice(result.error);
  }, []);

  const send = React.useCallback(
    async (action: StudySessionAction, quiet = false) => {
      const current = sessionRef.current;
      if (!current) return;
      if (!quiet) setBusy(true);
      try {
        apply(await actions.send(current.id, action));
      } catch {
        setNotice('unavailable');
      } finally {
        if (!quiet) setBusy(false);
      }
    },
    [actions, apply],
  );

  const start = async () => {
    setBusy(true);
    try {
      apply(await actions.start(crypto.randomUUID()));
    } catch {
      setNotice('unavailable');
    } finally {
      setBusy(false);
    }
  };

  const reload = async () => {
    setBusy(true);
    try {
      setToday(await actions.reload());
      setNotice(null);
    } catch {
      setNotice('unavailable');
    } finally {
      setBusy(false);
    }
  };

  // Ticks the clock and refreshes today's totals while running.
  React.useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    const refresh = setInterval(() => {
      if (document.visibilityState === 'visible')
        actions
          .reload()
          .then(setToday)
          .catch(() => undefined);
    }, refreshMs);
    return () => {
      clearInterval(tick);
      clearInterval(refresh);
    };
  }, [running, actions]);

  // Only page visibility is observed. Hidden past the grace, the session is
  // auto-paused; coming back never resumes a paused session.
  React.useEffect(() => {
    const clearTimer = () => {
      if (autoPauseTimer.current) clearTimeout(autoPauseTimer.current);
      autoPauseTimer.current = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (sessionRef.current?.state !== 'running') return;
        hiddenAt.current = Date.now();
        void send('hide', true);
        clearTimer();
        autoPauseTimer.current = setTimeout(
          () => {
            if (sessionRef.current?.state === 'running')
              void send('auto_pause', true);
          },
          studyTimerConfig.hiddenGraceSeconds * 1000 + 1000,
        );
        return;
      }
      clearTimer();
      const since = hiddenAt.current;
      hiddenAt.current = null;
      setNowMs(Date.now());
      if (since === null || sessionRef.current?.state !== 'running') return;
      // Back within the grace clears the hidden mark; otherwise pause.
      void send(
        shouldAutoPause(Date.now() - since) ? 'auto_pause' : 'resume',
        true,
      );
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      clearTimer();
    };
  }, [send]);

  if (!today.ok) {
    return (
      <section className="page-content planner-page">
        <h1>{t.title}</h1>
        <p role="status">
          {today.error === 'unauthenticated'
            ? t.login
            : today.error === 'unavailable'
              ? t.unavailable
              : t.error}
        </p>
        {today.error !== 'unauthenticated' && (
          <div className="actions">
            <Button variant="outlined" onClick={reload} disabled={busy}>
              {t.retry}
            </Button>
          </div>
        )}
      </section>
    );
  }

  const data = today.data;
  const noPlan = data.minutesGoal === null && data.tasksGoal === null;
  const status: PlannerStatus | 'no_plan' =
    session?.state === 'paused'
      ? 'paused'
      : noPlan
        ? 'no_plan'
        : plannerStatus({
            paused: false,
            minutes: data.minutes,
            minutesGoal: data.minutesGoal ?? 0,
            tasks: data.tasks,
            tasksGoal: data.tasksGoal ?? 0,
            dayFraction: data.dayFraction,
          });
  const seconds = session
    ? displaySeconds(session.accumulatedSeconds, session.runningSince, nowMs)
    : 0;
  const noticeText =
    notice === 'conflict'
      ? t.conflict
      : notice === 'rateLimited'
        ? t.rateLimited
        : notice === 'unauthenticated'
          ? t.login
          : notice
            ? t.failed
            : null;

  return (
    <section className="page-content planner-page">
      <h1>{t.title}</h1>
      <div className="planner-grid">
        <Card className="planner-timer" aria-labelledby="planner-timer-title">
          <div className="planner-card-head">
            <h2 id="planner-timer-title">{t.timer}</h2>
            <div role="status" aria-live="polite" aria-atomic="true">
              <StatusBadge tone={tones[status]}>{t.status[status]}</StatusBadge>
            </div>
          </div>
          {session ? (
            <p className="planner-clock">
              <span className="visually-hidden">{t.elapsed}: </span>
              <time dir="ltr" dateTime={`PT${seconds}S`}>
                {formatClock(seconds)}
              </time>
            </p>
          ) : (
            <p className="hint">{t.idle}</p>
          )}
          <div className="planner-controls">
            {!session && (
              <Button onClick={start} disabled={busy}>
                {t.start}
              </Button>
            )}
            {session?.state === 'running' && (
              <Button
                variant="tonal"
                onClick={() => void send('pause')}
                disabled={busy}
              >
                {t.pause}
              </Button>
            )}
            {session?.state === 'paused' && (
              <Button onClick={() => void send('resume')} disabled={busy}>
                {t.resume}
              </Button>
            )}
            {session && (
              <Button
                variant="outlined"
                onClick={() => void send('end')}
                disabled={busy}
              >
                {t.end}
              </Button>
            )}
          </div>
          {noticeText && (
            <Banner tone={notice === 'conflict' ? 'info' : 'warning'}>
              {noticeText}
            </Banner>
          )}
          <p className="hint">{t.autoPause}</p>
        </Card>
        <Card className="planner-today" aria-labelledby="planner-today-title">
          <h2 id="planner-today-title">
            {t.today}{' '}
            <time className="hint" dateTime={data.date}>
              {data.date}
            </time>
          </h2>
          <Goal
            label={t.minutes}
            value={data.minutes}
            goal={data.minutesGoal}
            t={t}
          />
          <Goal
            label={t.tasks}
            value={data.tasks}
            goal={data.tasksGoal}
            t={t}
          />
          {noPlan && <p className="hint">{t.noPlan}</p>}
        </Card>
      </div>
      <p className="hint planner-estimate">{t.estimate}</p>
    </section>
  );
}

function Goal({
  label,
  value,
  goal,
  t,
}: {
  label: string;
  value: number;
  goal: number | null;
  t: (typeof text)['en'];
}) {
  return (
    <div className="planner-goal">
      <div className="planner-goal-head">
        <span>{label}</span>
        <span>
          {goal === null
            ? `${value} · ${t.noGoal}`
            : `${value} ${t.of} ${goal}`}
        </span>
      </div>
      <ProgressBar label={label} value={percent(value, goal)} />
    </div>
  );
}
