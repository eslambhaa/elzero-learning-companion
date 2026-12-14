import { createElement, Fragment, type ReactNode } from 'react';
import { resolveTimeZone } from '@elzero/shared';
import type { Locale } from '../preferences';

// Copy and pure formatters for the planner page (#84b). Nothing here reads
// the clock or the process time zone: flag dates are formatted in the
// learner's saved zone (UTC when missing or invalid) and calendar dates from
// their own parts. Numbers sit in <bdi> with the locale's digits; Arabic
// counted nouns follow Intl.PluralRules. Safe to import from the timer island.

export const plannerText = {
  en: {
    eyebrow: 'Habits and focus time',
    heading: 'Study planner and focus timer',
    lead: 'Time is never counted just for opening this page: start a session yourself and pause it at any time.',
    loading: 'Loading your planner…',
    etaBefore: 'Estimated finish: about ',
    etaAfter: '',
    etaDone: 'No required items left',
    etaNone: 'No estimate yet',
    etaFailed: 'The finish estimate could not be loaded.',
    paceBefore: 'From your pace over the last ',
    paceMiddle: ': ',
    paceAfter: ' items a week. It changes as you study and is not a deadline.',
    planTitle: "Today's suggested plan",
    planNote:
      'A suggestion from your daily goals and open courses; nothing is scheduled or saved.',
    untitled: 'Untitled course',
    openCourse: 'Open course',
    remaining: 'Left in this course: ',
    defaultsBefore: 'Where a daily goal is not saved, the plan assumes ',
    defaultsMiddle: ' and about ',
    defaultsAfter: ' per task.',
    defaultTasksBefore:
      'Your daily tasks goal is not saved, so the plan assumes ',
    defaultTasksAfter: '.',
    defaultMinutesBefore:
      'Your daily minutes goal is not saved, so the plan assumes about ',
    defaultMinutesAfter: ' per task.',
    weekly:
      'A weekly schedule is not available yet; this plan is for today only.',
    openLesson: 'Open lesson',
    flagged: 'Flagged on ',
    limitBefore: 'Showing the newest ',
    limitAfter: ' flagged lessons.',
    utc: 'Dates follow UTC because no valid time zone is saved.',
    utcUnread: 'Dates follow UTC because your time zone could not be read.',
    weekBefore: 'Summary of the last ',
    focusRow: 'Focus time (estimate)',
    lessonsRow: 'Lessons you marked complete',
    assignmentsRow: 'Assignments you submitted (not verified)',
    honesty:
      'Nothing here is verified: focus time is an estimate and both counts are your own records.',
    signedOut: 'Sign in to use the planner.',
    signIn: 'Sign in',
  },
  ar: {
    eyebrow: 'العادات ووقت التركيز',
    heading: 'مخطط المذاكرة ومؤقت التركيز',
    lead: 'لا يُحسب الوقت بمجرد فتح الصفحة: ابدأ جلسة بنفسك وأوقفها مؤقتًا متى شئت.',
    loading: 'جارٍ تحميل المخطط…',
    etaBefore: 'الإنهاء التقديري: ',
    etaAfter: ' تقريبًا',
    etaDone: 'لا عناصر مطلوبة متبقية',
    etaNone: 'لا يوجد تقدير بعد',
    etaFailed: 'تعذّر تحميل موعد الإنهاء التقديري.',
    paceBefore: 'من وتيرتك في آخر ',
    paceMiddle: ': ',
    paceAfter: ' من العناصر أسبوعيًا. يتغير مع مذاكرتك وليس موعدًا نهائيًا.',
    planTitle: 'خطة اليوم المقترحة',
    planNote:
      'اقتراح من أهدافك اليومية والمسارات المفتوحة؛ لا يُجدوَل أو يُحفظ شيء.',
    untitled: 'مسار بلا عنوان',
    openCourse: 'افتح المسار',
    remaining: 'المتبقي في هذا المسار: ',
    defaultsBefore: 'حين لا يكون هدف يومي محفوظًا، تفترض الخطة ',
    defaultsMiddle: ' وحوالي ',
    defaultsAfter: ' لكل مهمة.',
    defaultTasksBefore: 'هدف المهام اليومي غير محفوظ، لذا تفترض الخطة ',
    defaultTasksAfter: '.',
    defaultMinutesBefore:
      'هدف الدقائق اليومي غير محفوظ، لذا تفترض الخطة حوالي ',
    defaultMinutesAfter: ' لكل مهمة.',
    weekly: 'جدول الأسبوع غير متاح بعد؛ هذه الخطة لليوم فقط.',
    openLesson: 'افتح الدرس',
    flagged: 'أُضيف للمراجعة في ',
    limitBefore: 'يظهر هنا آخر ',
    limitAfter: ' من الدروس المحددة للمراجعة.',
    utc: 'التواريخ بتوقيت UTC لأنه لا توجد منطقة زمنية صالحة محفوظة.',
    utcUnread: 'التواريخ بتوقيت UTC لأنه تعذّرت قراءة منطقتك الزمنية.',
    weekBefore: 'ملخص آخر ',
    focusRow: 'وقت التركيز (تقديري)',
    lessonsRow: 'دروس أقررت بإكمالها',
    assignmentsRow: 'تكليفات أرسلتها (غير موثّقة)',
    honesty: 'لا شيء هنا موثّق: وقت التركيز تقديري، والعددان من تسجيلك أنت.',
    signedOut: 'سجّل الدخول لاستخدام المخطط.',
    signIn: 'تسجيل الدخول',
  },
} as const;

/** The Intl tag: Arabic-Indic digits in Arabic, Latin in English. */
export const localeTag = (locale: Locale) => (locale === 'ar' ? 'ar-EG' : 'en');

// One formatter per locale (and zone), built on first use: the timer island
// re-renders every second while a session runs.
const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

function cached<T>(map: Map<string, T>, key: string, make: () => T): T {
  let value = map.get(key);
  if (value === undefined) {
    value = make();
    map.set(key, value);
  }
  return value;
}

/** A whole number in the locale's digits, e.g. 20 → "20" / "٢٠". */
export const formatNumber = (locale: Locale, n: number) =>
  cached(
    numberFormats,
    `${locale}|whole`,
    () => new Intl.NumberFormat(localeTag(locale)),
  ).format(n);

/** A pace with at most one decimal, e.g. 2.5 → "2.5" / "٢٫٥". */
export const formatPace = (locale: Locale, n: number) =>
  cached(
    numberFormats,
    `${locale}|pace`,
    () =>
      new Intl.NumberFormat(localeTag(locale), {
        maximumFractionDigits: 1,
      }),
  ).format(n);

/** A long date ("December 14, 2026") in the given zone. */
const longDate = (locale: Locale, timeZone: string) =>
  cached(
    dateFormats,
    `${locale}|${timeZone}`,
    () =>
      new Intl.DateTimeFormat(localeTag(locale), {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone,
      }),
  );

const bdi = (text: string) => createElement('bdi', null, text);
const join = (...parts: ReactNode[]) => createElement(Fragment, null, ...parts);
const arabicPlural = new Intl.PluralRules('ar');

type Forms = Record<Intl.LDMLPluralRule, string>;

// Arabic forms by plural category: "one" and "two" are whole phrases with no
// digit; the others follow the number.
const arabicForms = {
  weeks: {
    zero: 'أسبوع',
    one: 'أسبوع واحد',
    two: 'أسبوعان',
    few: 'أسابيع',
    many: 'أسبوعًا',
    other: 'أسبوع',
  },
  minutes: {
    zero: 'دقيقة',
    one: 'دقيقة واحدة',
    two: 'دقيقتان',
    few: 'دقائق',
    many: 'دقيقة',
    other: 'دقيقة',
  },
  hours: {
    zero: 'ساعة',
    one: 'ساعة واحدة',
    two: 'ساعتان',
    few: 'ساعات',
    many: 'ساعة',
    other: 'ساعة',
  },
  tasks: {
    zero: 'مهمة',
    one: 'مهمة واحدة',
    two: 'مهمتان',
    few: 'مهام',
    many: 'مهمة',
    other: 'مهمة',
  },
  items: {
    zero: 'عنصر',
    one: 'عنصر واحد',
    two: 'عنصران',
    few: 'عناصر',
    many: 'عنصرًا',
    other: 'عنصر',
  },
  lessons: {
    zero: 'درس',
    one: 'درس واحد',
    two: 'درسان',
    few: 'دروس',
    many: 'درسًا',
    other: 'درس',
  },
  days: {
    zero: 'يوم',
    one: 'يوم واحد',
    two: 'يومان',
    few: 'أيام',
    many: 'يومًا',
    other: 'يوم',
  },
} satisfies Record<string, Forms>;

function arabicCount(n: number, forms: Forms): ReactNode {
  const category = arabicPlural.select(n);
  const form = forms[category];
  return category === 'one' || category === 'two'
    ? form
    : join(bdi(formatNumber('ar', n)), ` ${form}`);
}

function englishCount(n: number, one: string, other: string): ReactNode {
  return join(bdi(formatNumber('en', n)), ` ${n === 1 ? one : other}`);
}

/** "1 week", "3 weeks" / "أسبوع واحد", "٣ أسابيع". */
export const weeksText = (locale: Locale, n: number): ReactNode =>
  locale === 'en'
    ? englishCount(n, 'week', 'weeks')
    : arabicCount(n, arabicForms.weeks);

/** "20 min" / "٢٠ دقيقة", "دقيقتان". */
export const minutesText = (locale: Locale, n: number): ReactNode =>
  locale === 'en'
    ? englishCount(n, 'min', 'min')
    : arabicCount(n, arabicForms.minutes);

/** "1 task", "3 tasks" / "مهمة واحدة", "٣ مهام". */
export const tasksText = (locale: Locale, n: number): ReactNode =>
  locale === 'en'
    ? englishCount(n, 'task', 'tasks')
    : arabicCount(n, arabicForms.tasks);

/** "1 item", "5 items" / "عنصر واحد", "٥ عناصر". */
export const itemsText = (locale: Locale, n: number): ReactNode =>
  locale === 'en'
    ? englishCount(n, 'item', 'items')
    : arabicCount(n, arabicForms.items);

/** "1 lesson", "3 lessons" / "درس واحد", "٣ دروس". */
export const lessonsText = (locale: Locale, n: number): ReactNode =>
  locale === 'en'
    ? englishCount(n, 'lesson', 'lessons')
    : arabicCount(n, arabicForms.lessons);

/** "7 days" / "٧ أيام". */
export const daysText = (locale: Locale, n: number): ReactNode =>
  locale === 'en'
    ? englishCount(n, 'day', 'days')
    : arabicCount(n, arabicForms.days);

/** "45 min", "1 h", "5 h 40 min" / "ساعتان و٥ دقائق". */
export function durationText(locale: Locale, minutes: number): ReactNode {
  if (minutes < 60) return minutesText(locale, minutes);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (locale === 'en')
    return rest === 0
      ? join(bdi(formatNumber(locale, hours)), ' h')
      : join(
          bdi(formatNumber(locale, hours)),
          ' h ',
          bdi(formatNumber(locale, rest)),
          ' min',
        );
  const hoursPart = arabicCount(hours, arabicForms.hours);
  return rest === 0
    ? hoursPart
    : join(hoursPart, ' و', minutesText(locale, rest));
}

/** "3 tasks, about 60 min" or "About 40 min" / "٣ مهام، حوالي ٦٠ دقيقة". */
export function planItemText(
  locale: Locale,
  tasks: number | undefined,
  minutes: number,
): ReactNode {
  if (locale === 'en')
    return tasks === undefined
      ? join('About ', minutesText(locale, minutes))
      : join(
          tasksText(locale, tasks),
          ', about ',
          minutesText(locale, minutes),
        );
  return tasks === undefined
    ? join('حوالي ', minutesText(locale, minutes))
    : join(tasksText(locale, tasks), '، حوالي ', minutesText(locale, minutes));
}

/** A calendar date ('YYYY-MM-DD') read from its own parts, never shifted. */
export function calendarDateText(locale: Locale, date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return longDate(locale, 'UTC').format(
    new Date(Date.UTC(year!, month! - 1, day!)),
  );
}

/** The day a lesson was flagged, in the saved zone (UTC when none). */
export function flaggedDateText(
  locale: Locale,
  iso: string,
  timeZone: string | null,
): string {
  return longDate(locale, resolveTimeZone(timeZone)).format(new Date(iso));
}
