import { createElement, Fragment, type ReactNode } from 'react';
import {
  resolveTimeZone,
  reviewScheduleConfig,
  weekPlanConfig,
  type WeekResponse,
} from '@elzero/shared';
import type { Locale } from '../preferences';

// Copy and pure formatters for the planner page (#84b). Nothing here reads
// the clock or the process time zone: flag dates are formatted in the
// learner's saved zone (UTC when missing or invalid) and calendar dates from
// their own parts. Numbers sit in <bdi> with the locale's digits; Arabic
// counted nouns follow Intl.PluralRules. Safe to import from the client
// islands (the timer, the week plan form and the review actions). Weekday
// names come from Intl, never from a literal here.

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
    // #84c: the week plan card and its form.
    weekPlanTitle: "This week's plan",
    editWeek: 'Edit week plan',
    todayTag: 'Today',
    counted: 'Counted for your streak',
    graceBefore: 'Counted with the ',
    graceAfter: '-hour grace',
    weekNote:
      'Focus minutes are a timer estimate; done items include ones you marked yourself.',
    dailyGoalNote: 'Every day follows your daily goal.',
    nonePrompt:
      'Set the minutes for each day with Edit week plan, or save a daily minutes goal.',
    noPlanDay: 'No plan',
    minuteUnit: ' min',
    plannedBefore: 'Planned: ',
    carriedBefore: 'Includes ',
    carriedAfter: ' min carried over',
    doneAfter: ' done',
    save: 'Save',
    useDaily: 'Use my daily goal',
    cancel: 'Cancel',
    fieldError: 'Enter a whole number from 0 to 480 in steps of 5.',
    // #84c: spaced review.
    reviewTitle: 'Spaced review',
    overdue: 'Overdue',
    dueToday: 'Due today',
    tomorrow: 'Tomorrow',
    markReviewed: 'Mark reviewed',
    changeDate: 'Change date',
    newDate: 'New review date',
    changed: 'This item changed on another device; showing the latest.',
    gone: 'This lesson is no longer in your review list.',
    stepsBefore: 'Review gaps grow step by step: ',
    reviewStepBefore: 'Review ',
    // The timer island's texts for the same outcomes.
    writeFailed: 'That did not work. Try again.',
    writeRateLimited: 'Too many changes. Wait a moment and try again.',
    writeUnavailable: 'The planner service is unavailable.',
    // The waking panel's "couldn't load" line (183c).
    loadFailedTitle: "Your study planner couldn't load",
    loadFailedBody:
      'The server answered, but your study planner could not be loaded. Try again in a moment.',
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
    weekPlanTitle: 'خطة الأسبوع',
    editWeek: 'تعديل خطة الأسبوع',
    todayTag: 'اليوم',
    counted: 'يوم محتسب في السلسلة',
    graceBefore: 'محتسب بمهلة ',
    graceAfter: '',
    weekNote:
      'دقائق التركيز تقدير من المؤقت، والمهام المكتملة تشمل ما علّمته بنفسك.',
    dailyGoalNote: 'كل الأيام تتبع هدفك اليومي.',
    nonePrompt:
      'حدّد دقائق كل يوم من تعديل خطة الأسبوع، أو احفظ هدفًا يوميًا للدقائق.',
    noPlanDay: 'لا خطة',
    minuteUnit: ' د',
    plannedBefore: 'المخطط: ',
    carriedBefore: 'يشمل ',
    carriedAfter: ' د مرحَّلة',
    doneAfter: ' مكتملة',
    save: 'حفظ',
    useDaily: 'استخدم هدفي اليومي',
    cancel: 'إلغاء',
    fieldError: 'أدخل عددًا صحيحًا من ٠ إلى ٤٨٠ بخطوات من ٥.',
    reviewTitle: 'المراجعة المتباعدة',
    overdue: 'متأخرة',
    dueToday: 'اليوم',
    tomorrow: 'غدًا',
    markReviewed: 'تمت المراجعة',
    changeDate: 'تغيير الموعد',
    newDate: 'موعد المراجعة الجديد',
    changed: 'تغيّر هذا العنصر من جهاز آخر؛ تم عرض الأحدث.',
    gone: 'لم يعد هذا الدرس في قائمة المراجعة.',
    stepsBefore: 'تتباعد المراجعات خطوة بخطوة: ',
    reviewStepBefore: 'المراجعة ',
    writeFailed: 'لم تنجح العملية. حاول مرة أخرى.',
    writeRateLimited: 'تغييرات كثيرة. انتظر لحظة ثم حاول مرة أخرى.',
    writeUnavailable: 'خدمة المخطط غير متاحة.',
    loadFailedTitle: 'تعذّر تحميل مخطط المذاكرة',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل مخطط المذاكرة. حاول مرة أخرى بعد قليل.',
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

// --- #84c: the week plan and spaced review ------------------------------------

const weekdayFormats = new Map<string, Intl.DateTimeFormat>();

/** A calendar date's UTC midnight, from its own parts. */
const utcDay = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year!, month! - 1, day!);
};

/** The weekday name of a 'YYYY-MM-DD' date from Intl, read in UTC. */
export function weekdayText(
  locale: Locale,
  date: string,
  form: 'short' | 'long',
): string {
  return cached(
    weekdayFormats,
    `${locale}|${form}`,
    () =>
      new Intl.DateTimeFormat(localeTag(locale), {
        weekday: form,
        timeZone: 'UTC',
      }),
  ).format(new Date(utcDay(date)));
}

/** The day of the month of a 'YYYY-MM-DD' date, in the locale's digits. */
export const dayNumberText = (locale: Locale, date: string) =>
  formatNumber(locale, Number(date.slice(8, 10)));

const unit = (locale: Locale) => plannerText[locale].minuteUnit;

/** "20/63 min" or "15 min" / "٢٠/٦٣ د": focus over the day's plan. */
export function dayMinutesText(
  locale: Locale,
  focus: number,
  planned: number | null,
): ReactNode {
  const value =
    planned === null
      ? formatNumber(locale, focus)
      : `${formatNumber(locale, focus)}/${formatNumber(locale, planned)}`;
  return join(bdi(value), unit(locale));
}

/** "Planned: 60 min" / "المخطط: ٦٠ د". */
export const plannedText = (locale: Locale, minutes: number): ReactNode =>
  join(
    plannerText[locale].plannedBefore,
    bdi(formatNumber(locale, minutes)),
    unit(locale),
  );

/** "Includes 3 min carried over" / "يشمل ٣ د مرحَّلة". */
export const carriedText = (locale: Locale, minutes: number): ReactNode =>
  join(
    plannerText[locale].carriedBefore,
    bdi(formatNumber(locale, minutes)),
    plannerText[locale].carriedAfter,
  );

/** "2 done" / "مهمتان مكتملتان", "٣ مهام مكتملة". */
export function doneText(locale: Locale, n: number): ReactNode {
  if (locale === 'en')
    return join(bdi(formatNumber(locale, n)), plannerText.en.doneAfter);
  return arabicPlural.select(n) === 'two'
    ? 'مهمتان مكتملتان'
    : join(arabicCount(n, arabicForms.tasks), plannerText.ar.doneAfter);
}

/** "Counted with the 12-hour grace" / "محتسب بمهلة ١٢ ساعة". */
export function graceText(locale: Locale, hours: number): ReactNode {
  const t = plannerText[locale];
  return locale === 'en'
    ? join(t.graceBefore, bdi(formatNumber(locale, hours)), t.graceAfter)
    : join(t.graceBefore, arabicCount(hours, arabicForms.hours));
}

/** "Review 2" / "المراجعة ٢". */
export const reviewStepText = (locale: Locale, step: number): ReactNode =>
  join(plannerText[locale].reviewStepBefore, bdi(formatNumber(locale, step)));

/** The review steps from the config: "1, 3, 7, 14, then every 30 days." */
export function stepsText(locale: Locale): ReactNode {
  const days = reviewScheduleConfig.intervalsDays;
  const last = days[days.length - 1]!;
  const parts: ReactNode[] = [plannerText[locale].stepsBefore];
  days.slice(0, -1).forEach((n, i) => {
    if (i > 0) parts.push(locale === 'en' ? ', ' : ' و');
    parts.push(bdi(formatNumber(locale, n)));
  });
  if (locale === 'en')
    parts.push(', then every ', bdi(formatNumber(locale, last)), ' days.');
  else parts.push(' ثم كل ', arabicCount(last, arabicForms.days), '.');
  return join(...parts);
}

// "بعد يومين" takes the genitive dual after بعد.
const arabicAfterDays: Forms = { ...arabicForms.days, two: 'يومين' };

/**
 * The due label of a review item from the API's own dates: overdue, due
 * today, tomorrow or in n days. Never reads the clock.
 */
export function dueText(
  locale: Locale,
  today: string,
  dueOn: string,
): { tone: 'warning' | 'info' | 'neutral'; text: ReactNode } {
  const t = plannerText[locale];
  const diff = Math.round((utcDay(dueOn) - utcDay(today)) / 86_400_000);
  if (diff < 0) return { tone: 'warning', text: t.overdue };
  if (diff === 0) return { tone: 'info', text: t.dueToday };
  if (diff === 1) return { tone: 'neutral', text: t.tomorrow };
  return {
    tone: 'neutral',
    text:
      locale === 'en'
        ? join('In ', bdi(formatNumber(locale, diff)), ' days')
        : join('بعد ', arabicCount(diff, arabicAfterDays)),
  };
}

/** A 'YYYY-MM-DD' date n days later, from its UTC parts. */
export function addCalendarDays(date: string, n: number): string {
  return new Date(utcDay(date) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Minutes rounded to the form's step and kept within 0 to the day maximum. */
function toMinuteStep(n: number): number {
  const { minuteStep, maxDayMinutes } = weekPlanConfig;
  return Math.min(
    maxDayMinutes,
    Math.max(0, Math.round(n / minuteStep) * minuteStep),
  );
}

/**
 * The week plan form's seven values in week order (empty means 0). Saved
 * week minutes are already valid and stay as they are; a prefill from the
 * daily goal (any whole number from 5 to 480) is rounded to the form's
 * 5-minute step, so Save works without an edit.
 */
export function weekPlanValues(week: WeekResponse): string[] {
  const minutes = week.plan === 'week_plan' ? week.minutes : null;
  return week.days.map((day) => {
    if (minutes) {
      const value = minutes[day.weekday - 1];
      return value === null || value === undefined ? '' : String(value);
    }
    const planned = day.plannedMinutes;
    return planned === null || planned === undefined
      ? ''
      : String(toMinuteStep(planned));
  });
}

/** The form's week-order values back in ISO order (weekday 1 first). */
export function isoMinutes(week: WeekResponse, values: string[]): number[] {
  const minutes: number[] = Array.from({ length: 7 }, () => 0);
  week.days.forEach((day, i) => {
    const value = (values[i] ?? '').trim();
    minutes[day.weekday - 1] = value === '' ? 0 : Number(value);
  });
  return minutes;
}

/** Per field, as weekPlanPutSchema checks: whole, 0 to 480, steps of 5. */
export function weekPlanErrors(values: string[]): ('invalid' | null)[] {
  return values.map((raw) => {
    const value = raw.trim();
    if (value === '') return null;
    if (!/^\d+$/.test(value)) return 'invalid';
    const n = Number(value);
    return n <= weekPlanConfig.maxDayMinutes &&
      n % weekPlanConfig.minuteStep === 0
      ? null
      : 'invalid';
  });
}

/** A failed write's text: the same texts the timer shows. */
export function writeErrorText(locale: Locale, error: string): string {
  const t = plannerText[locale];
  if (error === 'rateLimited') return t.writeRateLimited;
  if (error === 'unavailable') return t.writeUnavailable;
  return t.writeFailed;
}

/**
 * What a review action's result does on the page (A26). Success closes the
 * date panel (focus back on its toggle after a new date) and refreshes. A
 * 409 refreshes and keeps the notice on the item, which stays. A 404
 * refreshes too, but the item leaves the list, so its notice goes to the
 * card's status region. Any other error keeps the item and its Banner.
 */
export function reviewOutcome(
  error: string | null,
  action: 'reviewed' | 'reschedule',
): {
  cardGone: boolean;
  refresh: boolean;
  closePanel: boolean;
  focusToggle: boolean;
} {
  return {
    cardGone: error === 'notFound',
    refresh: error === null || error === 'conflict' || error === 'notFound',
    closePanel: error === null,
    focusToggle: error === null && action === 'reschedule',
  };
}

/**
 * Moves focus to `target` once a request has ended (A26): only when
 * `pending` is false, so the toggle is no longer disabled (focus() on a
 * disabled button does nothing), and only once per request that asked for
 * it. Returns whether it focused.
 */
export function focusWhenIdle(
  pending: boolean,
  wanted: { current: boolean },
  target: { focus: () => void } | null,
): boolean {
  if (pending || !wanted.current || target === null) return false;
  wanted.current = false;
  target.focus();
  return true;
}

/** A review action's notice: changed elsewhere, gone, or the write error. */
export function reviewNoticeText(locale: Locale, error: string): string {
  const t = plannerText[locale];
  if (error === 'conflict') return t.changed;
  if (error === 'notFound') return t.gone;
  return writeErrorText(locale, error);
}
