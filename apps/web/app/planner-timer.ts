import { studyTimerConfig } from '@elzero/shared';

export type PlannerStatus = 'paused' | 'goal_met' | 'behind' | 'on_track';

// The status chip's labels and tones, shared by the planner and the dashboard
// (#82) so that both show the same words.
export const plannerStatusText = {
  en: {
    paused: 'Paused',
    goal_met: 'Goal met',
    behind: 'Behind',
    on_track: 'On track',
  },
  ar: {
    paused: 'متوقف مؤقتًا',
    goal_met: 'تحقق الهدف',
    behind: 'متأخر عن الخطة',
    on_track: 'على المسار',
  },
} satisfies Record<'en' | 'ar', Record<PlannerStatus, string>>;

export const plannerStatusTone: Record<
  PlannerStatus,
  'neutral' | 'info' | 'success' | 'warning'
> = {
  paused: 'neutral',
  goal_met: 'success',
  behind: 'warning',
  on_track: 'info',
};

// Shown when neither daily goal is set.
export const plannerNoPlanText: Record<'en' | 'ar', string> = {
  en: 'Set your daily minutes and tasks goals during onboarding to track them here.',
  ar: 'حدّد هدفك اليومي من الدقائق والمهام أثناء الإعداد لتتابعه هنا.',
};

// Goal met needs both daily targets. Behind means either target is below its
// share of the day passed so far. A paused timer always shows Paused.
export function plannerStatus({
  paused,
  minutes,
  minutesGoal,
  tasks,
  tasksGoal,
  dayFraction,
}: {
  paused: boolean;
  minutes: number;
  minutesGoal: number;
  tasks: number;
  tasksGoal: number;
  dayFraction: number;
}): PlannerStatus {
  if (paused) return 'paused';
  if (minutes >= minutesGoal && tasks >= tasksGoal) return 'goal_met';
  const share = Math.min(1, Math.max(0, dayFraction));
  if (
    minutes < Math.floor(minutesGoal * share) ||
    tasks < Math.floor(tasksGoal * share)
  )
    return 'behind';
  return 'on_track';
}

// The page pauses the timer once it has been hidden past the grace.
export function shouldAutoPause(hiddenMs: number): boolean {
  return hiddenMs > studyTimerConfig.hiddenGraceSeconds * 1000;
}

// Seconds shown on the running clock: the server's accumulated time plus the
// current stretch, capped like the server. Display only; the server counts.
export function displaySeconds(
  accumulatedSeconds: number,
  runningSince: string | null,
  nowMs: number,
): number {
  const running = runningSince
    ? Math.max(0, Math.floor((nowMs - Date.parse(runningSince)) / 1000))
    : 0;
  return Math.min(
    accumulatedSeconds + running,
    studyTimerConfig.maxSessionSeconds,
  );
}

export function formatClock(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${h}:${pad(m)}:${pad(s)}`;
}
