import type { RoadmapResponse } from '@elzero/shared';
import type { ApiResult } from '../api-preferences';
import type { Locale } from '../preferences';

// Copy shared by the roadmap and stage views. It lives here, not in
// roadmap-view.tsx, so the stage page's bundle does not pull in RoadmapView.

type Noun = 'lesson' | 'assignment';

// Arabic count forms by Intl.PluralRules category. "one" and "two" are whole
// phrases (no digit); the other categories follow the number.
const arabicForms: Record<Noun, Record<Intl.LDMLPluralRule, string>> = {
  lesson: {
    zero: 'درس',
    one: 'درس واحد',
    two: 'درسان',
    few: 'دروس',
    many: 'درسًا',
    other: 'درس',
  },
  assignment: {
    zero: 'تكليف',
    one: 'تكليف واحد',
    two: 'تكليفان',
    few: 'تكليفات',
    many: 'تكليفًا',
    other: 'تكليف',
  },
};
const arabicPlural = new Intl.PluralRules('ar');

/** "37 lessons" / "37 درسًا": a count with its noun, in the locale's grammar. */
export function countLabel(locale: Locale, noun: Noun, count: number): string {
  if (locale === 'en') return `${count} ${count === 1 ? noun : `${noun}s`}`;
  const category = arabicPlural.select(count);
  const form = arabicForms[noun][category];
  return category === 'one' || category === 'two' ? form : `${count} ${form}`;
}

/** A YYYY-MM-DD date in the locale's medium style, or the raw text. */
export function formatDay(locale: Locale, day: string): string {
  const date = new Date(day);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(date);
}

export const roadmapText = {
  en: {
    preview: 'Locked preview',
    previewTitle: 'Locked stage preview',
    close: 'Close',
    title: 'Complete Learning Roadmap',
    courses: (count: number) => (count === 1 ? 'course' : 'courses'),
    eyebrow: 'Elzero Web School Front-End roadmap',
    versionPrefix: '',
    description:
      'Main courses form the core of the path and Extra courses add related skills. Courses are listed Main first, then Extra.',
    login: 'Sign in to view the roadmap.',
    unavailable: 'Roadmap service is unavailable.',
    error: 'The roadmap could not be loaded.',
    empty: 'No published roadmap is available yet.',
    noStages: 'This published version has no stages.',
    view: 'View',
    list: 'List',
    graph: 'Skill tree',
    filter: 'Filter',
    all: 'All',
    main: 'Main',
    extra: 'Extra',
    mainSection: 'Main courses',
    extraSection: 'Extra courses',
    unknownSection: 'Unclassified',
    open: 'Open stage',
    locked: 'Locked (preview only)',
    prerequisites: 'Prerequisites not established yet',
    notices: 'Roadmap notes',
    classification:
      'Classification is not available yet for some stages; they remain visible in every filter.',
    edges:
      'Prerequisites are not available yet; the arrangement does not show dependencies.',
    access:
      'Access status is not available yet. Progress and completion are not tracked on this page.',
  },
  ar: {
    preview: 'معاينة المقفول',
    previewTitle: 'معاينة المرحلة المقفولة',
    close: 'إغلاق',
    title: 'مسار التعلم الكامل',
    courses: (count: number) => (count >= 3 && count <= 10 ? 'كورسات' : 'كورس'),
    eyebrow: 'خارطة Front-End من أكاديمية الزيرو',
    versionPrefix: 'نسخة ',
    description:
      'الكورسات الأساسية هي قلب المسار، والإضافية تضيف مهارات مساندة. تظهر الأساسية أولًا ثم الإضافية.',
    login: 'سجّل الدخول لعرض المسار.',
    unavailable: 'خدمة المسار غير متاحة.',
    error: 'تعذّر تحميل المسار.',
    empty: 'لا يوجد مسار منشور بعد.',
    noStages: 'لا يحتوي هذا الإصدار المنشور على مراحل.',
    view: 'طريقة العرض',
    list: 'قائمة',
    graph: 'شجرة المهارات',
    filter: 'تصفية',
    all: 'الكل',
    main: 'أساسية',
    extra: 'إضافية',
    mainSection: 'الكورسات الأساسية',
    extraSection: 'الكورسات الإضافية',
    unknownSection: 'غير مصنّفة',
    open: 'فتح المرحلة',
    locked: 'مقفول (معاينة فقط)',
    prerequisites: 'المتطلبات السابقة غير محددة بعد',
    notices: 'ملاحظات المسار',
    classification:
      'تصنيف بعض المراحل غير متاح بعد؛ تظهر هذه المراحل في كل التصفيات.',
    edges: 'المتطلبات السابقة غير متاحة بعد؛ هذا الترتيب لا يوضح الاعتماديات.',
    access: 'حالة الوصول غير متاحة بعد. لا تتابع هذه الصفحة التقدم أو الإكمال.',
  },
};

/** The API error message, shared by the roadmap and stage pages. */
export function roadmapErrorMessage(
  locale: Locale,
  error: Extract<ApiResult<RoadmapResponse>, { ok: false }>['error'],
) {
  const t = roadmapText[locale];
  return error === 'unauthenticated'
    ? t.login
    : error === 'unavailable'
      ? t.unavailable
      : t.error;
}
