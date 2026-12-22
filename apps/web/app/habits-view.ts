import type { EtaResponse } from '@elzero/shared';
import type { Locale } from './preferences';

// The plan is course level, so the continue target is the course's stage
// page (#82 Q1) rather than a guessed lesson inside the course.
export function continueHref(key: string): string {
  return `/roadmap/${encodeURIComponent(key)}`;
}

export type NextUpSource = 'review' | 'plan';

// A returning learner gets a short way back in: what they flagged for review
// first, then the rest of today's plan (#82 AC16, from B031 AC6).
export function nextUpOrder({
  returning,
}: {
  returning: boolean;
}): NextUpSource[] {
  return returning ? ['review', 'plan'] : ['plan', 'review'];
}

// Neutral copy only: no guilt wording and no rewards for returning.
export const habitsText = {
  en: {
    welcomeBack:
      'Welcome back. Here is a short plan to pick up where you left off.',
    continueTitle: 'Continue learning',
    planItem: '{tasks} tasks, about {minutes} min',
    planRemaining: '{remaining} left in this course',
    planEmpty: 'No open course right now. The roadmap shows what unlocks next.',
    goToRoadmap: 'Open the roadmap',
    reviewTitle: 'Review later',
    reviewEmpty:
      'No lessons flagged for review. Use "Review later" on a lesson to add it here.',
    weeklyTitle: 'This week',
    weeklyRange: 'Last 7 days',
    completed: 'Items completed',
    timer: 'Focus time (estimate)',
    minutes: '{n} min',
    streak: 'Streak',
    streakUnavailable: "Streak isn't available right now.",
    evidence: 'By evidence',
    selfReport: 'Self-reported lessons',
    githubUrl: 'Submitted GitHub links (unverified)',
    timerNote:
      'Focus time is an estimate. It is not evidence of learning and earns no XP.',
    etaTitle: 'Estimated finish',
    etaOk:
      'About {weeks} weeks left at your pace of {pace} items per week. This is an estimate and changes as you study.',
    etaInsufficient:
      'There is not enough recent activity to estimate a finish yet. It appears after you complete items in more than one week.',
    loading: 'Loading…',
    error: 'This section could not be loaded. Try again later.',
    signIn: 'Sign in to see your learning summary.',
    milestoneTitle: 'You reached {percent}% of the Full Track',
    milestoneBody: 'Steady work pays off. Keep going at your own pace.',
    milestoneDone: 'You completed every required item in the Full Track.',
    milestoneClose: 'Close',
  },
  ar: {
    welcomeBack: 'أهلًا بعودتك. إليك خطة قصيرة لتكمل من حيث توقفت.',
    continueTitle: 'تابع التعلّم',
    planItem: '{tasks} مهام، حوالي {minutes} دقيقة',
    planRemaining: 'متبقٍ {remaining} في هذا المسار',
    planEmpty: 'لا يوجد مسار مفتوح الآن. تعرض خارطة التعلم ما يُفتح لاحقًا.',
    goToRoadmap: 'افتح خارطة التعلم',
    reviewTitle: 'مراجعة لاحقًا',
    reviewEmpty:
      'لا توجد دروس محددة للمراجعة. استخدم "مراجعة لاحقًا" في أي درس لإضافته هنا.',
    weeklyTitle: 'هذا الأسبوع',
    weeklyRange: 'آخر 7 أيام',
    completed: 'العناصر المكتملة',
    timer: 'وقت التركيز (تقديري)',
    minutes: '{n} دقيقة',
    streak: 'سلسلة الأيام',
    streakUnavailable: 'سلسلة الأيام غير متاحة الآن.',
    evidence: 'حسب نوع الدليل',
    selfReport: 'دروس بإقرار ذاتي',
    githubUrl: 'روابط GitHub مرسلة (غير موثقة)',
    timerNote: 'وقت التركيز تقديري. ليس دليلًا على التعلم ولا يمنح نقاط خبرة.',
    etaTitle: 'موعد الإنهاء التقديري',
    etaOk:
      'حوالي {weeks} أسابيع متبقية بوتيرتك الحالية {pace} عناصر في الأسبوع. هذا تقدير يتغير مع مذاكرتك.',
    etaInsufficient:
      'لا يوجد نشاط حديث كافٍ لتقدير موعد الإنهاء بعد. يظهر التقدير بعد إكمال عناصر في أكثر من أسبوع.',
    loading: 'جارٍ التحميل…',
    error: 'تعذّر تحميل هذا القسم. حاول مرة أخرى لاحقًا.',
    signIn: 'سجّل الدخول لعرض ملخص تعلّمك.',
    milestoneTitle: 'وصلت إلى {percent}% من المسار الكامل',
    milestoneBody: 'الاستمرار يصنع الفرق. تابع بالسرعة التي تناسبك.',
    milestoneDone: 'أكملت كل العناصر المطلوبة في المسار الكامل.',
    milestoneClose: 'إغلاق',
  },
} satisfies Record<Locale, Record<string, string>>;

export function fill(
  template: string,
  values: Record<string, string | number>,
) {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match,
  );
}

// The pace is shown with at most one decimal.
const pace = (value: number) => String(Math.round(value * 10) / 10);

// Always labeled as an estimate; with too little data it is neutral text
// without a date or a number of weeks.
export function etaLabel(eta: EtaResponse, locale: Locale) {
  const t = habitsText[locale];
  return eta.status === 'ok'
    ? fill(t.etaOk, { weeks: eta.weeksRemaining, pace: pace(eta.pacePerWeek) })
    : t.etaInsufficient;
}
