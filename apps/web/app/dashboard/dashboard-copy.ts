import { resolveTimeZone } from '@elzero/shared';
import type { Locale } from '../preferences';

// Dashboard copy (#82a). Neutral wording only: no learner name, no XP and no
// claim that a feature exists before it does (owner defaults Q2-Q6).
export const dashboardText = {
  en: {
    eyebrow: 'Daily learning hub',
    greeting: 'Welcome — ready for your next step?',
    greetingBack: 'Welcome back — ready for your next step?',
    releaseLead: 'Current content release:',
    releaseNote: 'Viewing history does not change your progress.',
    releaseNone: 'There is no published release yet.',
    releaseError: 'Content release history',
    heroChip: 'Continue learning',
    heroChipNew: 'Suggested first step',
    heroTrack: 'Track',
    heroRemaining: ' • {remaining} left in this course',
    openStage: 'Open stage',
    startFirstLesson: 'Start first lesson',
    openRoadmap: 'Open the roadmap',
    heroHint:
      'A suggestion from your daily goals. Minutes are suggested, not measured.',
    heroEmpty: 'No open course right now',
    signInAction: 'Sign in',
    goalTitle: 'Daily goal',
    goalMinutes: 'Study minutes (estimate)',
    goalTasks: 'Tasks completed',
    goalOf: '{value} of {goal}',
    noGoal: 'No goal set',
    setGoal: 'Set your daily goal',
    openPlanner: 'Open planner',
    progressTitle: 'Track progress: Core and Full',
    progressSubtitle:
      'Each track is counted separately. The Full Track certificate needs every required item.',
    progressDetails: 'Details and evidence',
    coreTitle: 'Core Track (main courses)',
    fullTitle: 'Full Track (main + extra)',
    required: ' required items',
    notAvailable: 'Not available yet',
    noRequired: 'No required items yet',
    noRelease: 'No published release yet',
    community: 'You can join the optional community',
    nextTitle: 'Next up',
    flagged: 'Flagged for review • {date}',
    review: 'Review',
    open: 'Open',
    reviewFailed: 'The review list could not be loaded.',
    planFailed: 'The plan could not be loaded.',
    challengeTitle: 'Weekly challenge',
    challengeChip: 'after verification only',
    challengeProgress: 'Verified progress',
    challengeProgressOf: 'Verified progress: {progress} of {target}',
    challengeCompleted: 'Completed',
    wakingTitle: 'Connecting to the server',
    wakingBody:
      'The server may need up to a minute to start. This page will load by itself when it is ready.',
    wakingAction: 'Try now',
    gaveUpTitle: "Can't reach the server",
    gaveUpBody: 'Check your connection, then try again.',
    gaveUpAction: 'Try again',
    loadFailedTitle: "The dashboard couldn't load",
    loadFailedBody:
      'The server answered, but the dashboard could not be loaded. Try again in a moment.',
    partialNotice: 'Some sections could not be loaded.',
    retryAction: 'Try again',
  },
  ar: {
    eyebrow: 'لوحة التحكم اليومية',
    greeting: 'أهلًا بك — جاهز لخطوتك التالية؟',
    greetingBack: 'أهلًا بعودتك — جاهز لخطوتك التالية؟',
    releaseLead: 'إصدار المحتوى الحالي:',
    releaseNote: 'عرض السجل لا يغيّر تقدمك.',
    releaseNone: 'لا يوجد إصدار منشور حاليًا.',
    releaseError: 'سجل إصدارات المحتوى',
    heroChip: 'تابع التعلّم',
    heroChipNew: 'خطوتك الأولى المقترحة',
    heroTrack: 'نسخة المسار',
    heroRemaining: ' • متبقٍ {remaining} في هذا المسار',
    openStage: 'افتح المرحلة',
    startFirstLesson: 'ابدأ أول درس',
    openRoadmap: 'افتح خارطة التعلم',
    heroHint: 'اقتراح من أهدافك اليومية. الدقائق مقترحة وليست مقيسة.',
    heroEmpty: 'لا يوجد مسار مفتوح الآن',
    signInAction: 'تسجيل الدخول',
    goalTitle: 'هدفك اليومي',
    goalMinutes: 'دقائق المذاكرة (تقديرية)',
    goalTasks: 'المهام المكتملة',
    goalOf: '{value} من {goal}',
    noGoal: 'لم تحدد هدفًا',
    setGoal: 'حدّد هدفك اليومي',
    openPlanner: 'افتح المخطط',
    progressTitle: 'تقدّم المسار: الأساسي والكامل',
    progressSubtitle:
      'يُحسب كل مسار منفصلًا. شهادة المسار الكامل تتطلب إكمال كل عناصره.',
    progressDetails: 'التفاصيل والأدلة',
    coreTitle: 'المسار الأساسي (Core)',
    fullTitle: 'المسار الكامل (Full)',
    required: ' عنصرًا مطلوبًا',
    notAvailable: 'غير متاح بعد',
    noRequired: 'لا توجد عناصر مطلوبة بعد',
    noRelease: 'لا يوجد إصدار منشور بعد',
    community: 'يمكنك الانضمام إلى المجتمع الاختياري',
    nextTitle: 'التالي في خطتك',
    flagged: 'علّمته للمراجعة • {date}',
    review: 'راجِع',
    open: 'افتح',
    reviewFailed: 'تعذّر تحميل قائمة المراجعة.',
    planFailed: 'تعذّر تحميل الخطة.',
    challengeTitle: 'تحدي الأسبوع',
    challengeChip: 'بعد التحقق فقط',
    challengeProgress: 'التقدم الموثّق',
    challengeProgressOf: 'التقدم الموثّق: {progress} من {target}',
    challengeCompleted: 'مكتمل',
    wakingTitle: 'جارٍ الاتصال بالخادم',
    wakingBody:
      'قد يحتاج الخادم إلى دقيقة حتى يعمل. ستُحمَّل الصفحة تلقائيًا عندما يصبح جاهزًا.',
    wakingAction: 'حاول الآن',
    gaveUpTitle: 'تعذّر الوصول إلى الخادم',
    gaveUpBody: 'تحقّق من اتصالك ثم حاول مرة أخرى.',
    gaveUpAction: 'حاول مرة أخرى',
    loadFailedTitle: 'تعذّر تحميل لوحة التحكم',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل لوحة التحكم. حاول مرة أخرى بعد قليل.',
    partialNotice: 'تعذّر تحميل بعض الأقسام.',
    retryAction: 'حاول مرة أخرى',
  },
} satisfies Record<Locale, Record<string, string>>;

const arabicPlural = new Intl.PluralRules('ar');

// Arabic count forms by Intl.PluralRules category, as countLabel does on the
// roadmap: "one" and "two" are whole phrases, the rest follow the number.
type Forms = Record<Intl.LDMLPluralRule, string>;
function arabicCount(forms: Forms, count: number) {
  const category = arabicPlural.select(count);
  const form = forms[category];
  return category === 'one' || category === 'two' ? form : `${count} ${form}`;
}

const days: Forms = {
  zero: 'يوم',
  one: 'يوم واحد',
  two: 'يومين',
  few: 'أيام',
  many: 'يومًا',
  other: 'يوم',
};
const minutes: Forms = {
  zero: 'دقيقة',
  one: 'دقيقة واحدة',
  two: 'دقيقتان',
  few: 'دقائق',
  many: 'دقيقة',
  other: 'دقيقة',
};
const tasks: Forms = {
  zero: 'مهمة',
  one: 'مهمة واحدة',
  two: 'مهمتان',
  few: 'مهام',
  many: 'مهمة',
  other: 'مهمة',
};
const stages: Forms = {
  zero: 'مرحلة',
  one: 'مرحلة واحدة',
  two: 'مرحلتان',
  few: 'مراحل',
  many: 'مرحلة',
  other: 'مرحلة',
};

/**
 * A minutes value split so the view can isolate the number alone:
 * "20 min" / "20 دقيقة", or a whole phrase ("دقيقة واحدة", "دقيقتان") with
 * count null. Number first in reading order in both locales.
 */
export function minutesParts(
  locale: Locale,
  count: number,
): { count: number | null; word: string } {
  if (locale === 'en') return { count, word: 'min' };
  const category = arabicPlural.select(count);
  return category === 'one' || category === 'two'
    ? { count: null, word: minutes[category] }
    : { count, word: minutes[category] };
}

/** "20 min" / "20 دقيقة", "3 دقائق", "دقيقة واحدة", "دقيقتان". */
export function minutesLabel(locale: Locale, count: number): string {
  return locale === 'en' ? `${count} min` : arabicCount(minutes, count);
}

/** "3 مهام", "11 مهمة", "مهمة واحدة", "مهمتان" (Arabic only). */
function tasksLabel(count: number): string {
  return arabicCount(tasks, count);
}

/**
 * "3 suggested tasks today, about 45 min" /
 * "3 مهام مقترحة اليوم، حوالي 45 دقيقة", with the Arabic count forms (and the
 * dual adjective for two tasks).
 */
export function heroLineLabel(
  locale: Locale,
  taskCount: number,
  minuteCount: number,
): string {
  if (locale === 'en')
    return `${taskCount} suggested tasks today, about ${minuteCount} min`;
  const suggested =
    arabicPlural.select(taskCount) === 'two' ? 'مقترحتان' : 'مقترحة';
  return `${tasksLabel(taskCount)} ${suggested} اليوم، حوالي ${minutesLabel(locale, minuteCount)}`;
}

/** "4-day streak" / "سلسلة 4 أيام". */
export function streakLabel(locale: Locale, count: number): string {
  return locale === 'en'
    ? `${count}-day streak`
    : `سلسلة ${arabicCount(days, count)}`;
}

/** "3 stages are not classified yet" / "3 مراحل لم تُصنَّف بعد". */
export function unclassifiedLabel(locale: Locale, count: number): string {
  if (locale === 'en')
    return count === 1
      ? '1 stage is not classified yet'
      : `${count} stages are not classified yet`;
  return `${arabicCount(stages, count)} لم تُصنَّف بعد`;
}

// Weekly challenge (#82c). The title and description come from the challenge
// key; an unknown key gets a generic title and no description, and the raw
// key is never shown. Nothing here says XP was earned: awards are not wired.
const verifiedPassesKey = 'weekly_verified_passes';

const passes: Forms = {
  zero: 'نجاح موثّق',
  one: 'نجاحًا موثّقًا واحدًا',
  two: 'نجاحين موثّقين',
  few: 'نجاحات موثّقة',
  many: 'نجاحًا موثّقًا',
  other: 'نجاح موثّق',
};

/** "Verified passes" / "النجاحات الموثّقة", else a generic title. */
export function challengeTitle(locale: Locale, key: string): string {
  if (key === verifiedPassesKey)
    return locale === 'en' ? 'Verified passes' : 'النجاحات الموثّقة';
  return locale === 'en' ? "This week's challenge" : 'تحدٍّ هذا الأسبوع';
}

/** What counts toward the challenge, or null for an unknown key. */
export function challengeDescription(
  locale: Locale,
  key: string,
  target: number,
): string | null {
  if (key !== verifiedPassesKey) return null;
  if (locale === 'en')
    return `Get ${target} verified ${target === 1 ? 'pass' : 'passes'} this week. Browser checks and lessons you mark complete do not count.`;
  return `حقّق ${arabicCount(passes, target)} هذا الأسبوع. فحوص المتصفح والدروس التي تعلّمها مكتملة لا تُحتسب.`;
}

const dayMs = 24 * 60 * 60 * 1000;

/**
 * "Last day: Friday, December 18" / "آخر يوم: الجمعة، ١٨ ديسمبر". periodEnd is
 * exclusive and already a local date in the learner's zone, so the last day
 * is the day before it, worked out and formatted in UTC so the runtime's zone
 * never shifts it. "(UTC)" is added when the saved zone is missing or
 * invalid, because the API then counted the week in UTC.
 */
export function challengeLastDay(
  locale: Locale,
  periodEnd: string,
  timeZone: string | null,
): string {
  const [year, month, day] = periodEnd.split('-').map(Number);
  const last = new Date(Date.UTC(year!, month! - 1, day!) - dayMs);
  const date = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(last);
  const utc = resolveTimeZone(timeZone) === 'UTC';
  return locale === 'en'
    ? `Last day: ${date}${utc ? ' (UTC)' : ''}`
    : `آخر يوم: ${date}${utc ? ' (بتوقيت UTC)' : ''}`;
}
