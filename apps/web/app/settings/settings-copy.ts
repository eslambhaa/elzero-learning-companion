import { createElement, Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { resolveTimeZone } from '@elzero/shared';
import type { ApiErrorKind } from '../api-preferences';
import type { Locale } from '../preferences';

// Copy and pure helpers for the settings page (#85a). Nothing here reads the
// clock, the network or the device: dates are formatted in the learner's
// saved zone (UTC when missing or invalid) and numbers in the locale's digits.
// Safe to import from the client islands.

export const settingsText = {
  en: {
    title: 'Settings',
    eyebrow: 'Preferences and privacy',
    lead: 'Your settings are private and are never shown to other learners.',
    loading: 'Loading your settings…',
    displayTitle: 'Display and accessibility',
    contentTitle: 'Content and privacy',
    studyTitle: 'Study preferences',
    notifyTitle: 'In-app notifications',
    language: 'Language and direction',
    accountDevice: 'Saved to your account and this device.',
    switchTo: 'Switch to',
    theme: 'Theme',
    toDark: 'Dark theme',
    toLight: 'Light theme',
    motion: 'Reduce motion',
    motionHint:
      'On this device only. When off, your system setting is followed.',
    buddy: 'Show the study buddy',
    buddyHint: 'On this device only.',
    buddyBlocked: 'This choice could not be saved on this device.',
    version: 'Published content version',
    publishedOn: 'Published on',
    noVersion: 'No version has been published yet.',
    versionFailed: 'The content version could not be loaded.',
    noSwitching: 'Choosing or switching versions is not available yet.',
    community: 'Community visibility',
    listedBefore: 'You appear on the leaderboard as ',
    listedAfter: '.',
    listedNoAlias: 'You appear on the leaderboard.',
    notListed:
      'You are not listed in the community. Nobody sees you unless you join.',
    communityFailed: 'Community status could not be loaded.',
    manage: 'Manage visibility',
    exportLabel: 'Export your data',
    // #40 40f (AC-16): the export button and its status line.
    exportText: 'Download a copy of your data as a file.',
    exportButton: 'Download my data',
    exportPreparing: 'Preparing your file…',
    exportDone: 'Your file is downloading.',
    exportErrors: {
      unauthenticated: 'Your session has ended. Sign in again.',
      unavailable: 'The export is not available right now. Try again later.',
      failed: 'Your data could not be exported. Try again.',
    },
    deleteLabel: 'Delete your account',
    // Account deletion is an owner step (docs/account-deletion.md); the
    // contact address and the period are added by the owner later.
    deleteText: 'Email the site owner to delete your account.',
    privacy:
      'This page never shows your email or name, and your settings are never shared with other learners.',
    zone: 'Time zone',
    notSet: 'Not set',
    zoneHint: 'Used for your day and your dates. Without it, UTC is used.',
    minutes: 'Daily minutes goal',
    tasks: 'Daily tasks goal',
    from: 'From',
    to: 'to',
    minutesUnit: 'minutes',
    tasksUnit: 'tasks',
    notSetNow: 'Not set now.',
    goalInvalid: 'Enter a whole number in this range.',
    save: 'Save',
    noChanges: 'No changes to save.',
    studySaved: 'Study preferences saved.',
    dashboardOnly:
      'Notices appear on the dashboard only and are never emailed.',
    signedOut: 'Sign in to manage your settings.',
    signIn: 'Sign in',
    topBar:
      'You can change the language and theme from the top bar without an account.',
    errors: {
      invalid: 'Some values are not valid.',
      unauthenticated: 'Your session has ended. Sign in again.',
      unavailable: 'Saving is not available right now. Try again later.',
      failed: 'Could not save. Try again.',
    } satisfies Record<ApiErrorKind, string>,
    // The waking panel's "couldn't load" line (183c).
    loadFailedTitle: "Your settings couldn't load",
    loadFailedBody:
      'The server answered, but your settings could not be loaded. Try again in a moment.',
  },
  ar: {
    title: 'الإعدادات',
    eyebrow: 'التفضيلات والخصوصية',
    lead: 'إعداداتك خاصة بك ولا تظهر لأي متعلم آخر.',
    loading: 'جارٍ تحميل الإعدادات…',
    displayTitle: 'العرض وسهولة الاستخدام',
    contentTitle: 'المحتوى والخصوصية',
    studyTitle: 'تفضيلات المذاكرة',
    notifyTitle: 'الإشعارات داخل التطبيق',
    language: 'اللغة والاتجاه',
    accountDevice: 'يُحفظ في حسابك وعلى هذا الجهاز.',
    switchTo: 'التبديل إلى',
    theme: 'المظهر',
    toDark: 'الوضع الداكن',
    toLight: 'الوضع الفاتح',
    motion: 'تقليل الحركة',
    motionHint: 'على هذا الجهاز فقط. عند الإيقاف يُتّبع إعداد نظامك.',
    buddy: 'إظهار رفيق المذاكرة',
    buddyHint: 'على هذا الجهاز فقط.',
    buddyBlocked: 'تعذّر حفظ هذا الاختيار على هذا الجهاز.',
    version: 'نسخة المحتوى المنشورة',
    publishedOn: 'نُشرت في',
    noVersion: 'لم تُنشر أي نسخة بعد.',
    versionFailed: 'تعذّر تحميل نسخة المحتوى.',
    noSwitching: 'اختيار نسخة أو الانتقال بين النسخ غير متاح بعد.',
    community: 'الظهور في المجتمع',
    listedBefore: 'تظهر في لوحة الترتيب باسمك المستعار ',
    listedAfter: '.',
    listedNoAlias: 'تظهر في لوحة الترتيب.',
    notListed: 'لا تظهر في المجتمع. لا يراك أحد ما لم تنضم بنفسك.',
    communityFailed: 'تعذّر تحميل حالة المجتمع.',
    manage: 'إدارة الظهور',
    exportLabel: 'تصدير بياناتك',
    exportText: 'نزّل نسخة من بياناتك في ملف.',
    exportButton: 'تنزيل بياناتي',
    exportPreparing: 'جارٍ تجهيز الملف…',
    exportDone: 'بدأ تنزيل الملف.',
    exportErrors: {
      unauthenticated: 'انتهت جلستك. سجّل الدخول مرة أخرى.',
      unavailable: 'التصدير غير متاح الآن. حاول لاحقًا.',
      failed: 'تعذّر تصدير بياناتك. حاول مرة أخرى.',
    },
    deleteLabel: 'حذف الحساب',
    deleteText: 'راسل صاحب الموقع لحذف حسابك.',
    privacy:
      'لا تعرض هذه الصفحة بريدك الإلكتروني أو اسمك، ولا ترسل إعداداتك إلى أي متعلم آخر.',
    zone: 'المنطقة الزمنية',
    notSet: 'غير محددة',
    zoneHint: 'تُستخدم لتحديد يومك وتواريخك. بدونها تُستخدم UTC.',
    minutes: 'هدف الدقائق اليومي',
    tasks: 'هدف المهام اليومي',
    from: 'من',
    to: 'إلى',
    minutesUnit: 'دقيقة',
    tasksUnit: 'مهمة',
    notSetNow: 'غير محدد الآن.',
    goalInvalid: 'أدخل عددًا صحيحًا ضمن هذا المدى.',
    save: 'حفظ',
    noChanges: 'لا تغييرات لحفظها.',
    studySaved: 'حُفظت تفضيلات المذاكرة.',
    dashboardOnly: 'تظهر الإشعارات في لوحة التحكم فقط، ولا تُرسل بالبريد.',
    signedOut: 'سجّل الدخول لإدارة إعداداتك.',
    signIn: 'تسجيل الدخول',
    topBar: 'يمكنك تغيير اللغة والمظهر من الشريط العلوي دون حساب.',
    errors: {
      invalid: 'بعض القيم غير صالحة.',
      unauthenticated: 'انتهت جلستك. سجّل الدخول مرة أخرى.',
      unavailable: 'الحفظ غير متاح الآن. حاول لاحقًا.',
      failed: 'تعذّر الحفظ. حاول مرة أخرى.',
    } satisfies Record<ApiErrorKind, string>,
    loadFailedTitle: 'تعذّر تحميل إعداداتك',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل إعداداتك. حاول مرة أخرى بعد قليل.',
  },
} as const;

/** Where an ended session signs in again, coming back here. */
export const signInHref = `/login?next=${encodeURIComponent('/settings')}`;

/** The Intl tag: Arabic-Indic digits in Arabic, Latin in English. */
export const localeTag = (locale: Locale) => (locale === 'ar' ? 'ar-EG' : 'en');

// One formatter per locale (and zone), built on first use.
const numberFormats = new Map<Locale, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** A whole number in the locale's digits, e.g. 20 → "20" / "٢٠". */
export function formatNumber(locale: Locale, n: number) {
  let format = numberFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(localeTag(locale));
    numberFormats.set(locale, format);
  }
  return format.format(n);
}

/**
 * The day, month and year of `iso` in the saved zone ("December 14, 2026"),
 * or in UTC when the zone is missing or unknown. Never the process zone.
 */
export function publishedDateText(
  locale: Locale,
  iso: string,
  timeZone: string | null,
) {
  const zone = resolveTimeZone(timeZone);
  const key = `${locale}|${zone}`;
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(localeTag(locale), {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: zone,
    });
    dateFormats.set(key, format);
  }
  return format.format(new Date(iso));
}

export type StudyValues = {
  timeZone: string | null;
  dailyMinutesGoal: number | null;
  dailyTasksGoal: number | null;
};
/** The study form's raw field values; '' when a field is empty. */
export type StudyForm = {
  timeZone: string;
  dailyMinutesGoal: string;
  dailyTasksGoal: string;
};
export type StudyPatch = Partial<{
  timeZone: string;
  dailyMinutesGoal: number;
  dailyTasksGoal: number;
}>;
export type GoalField = 'dailyMinutesGoal' | 'dailyTasksGoal';
export const goalFields: readonly GoalField[] = [
  'dailyMinutesGoal',
  'dailyTasksGoal',
];

/** The form's values for the saved preferences. */
export const studyForm = (saved: StudyValues): StudyForm => ({
  timeZone: saved.timeZone ?? '',
  dailyMinutesGoal:
    saved.dailyMinutesGoal === null ? '' : String(saved.dailyMinutesGoal),
  dailyTasksGoal:
    saved.dailyTasksGoal === null ? '' : String(saved.dailyTasksGoal),
});

/**
 * The fields that differ from what is saved. An empty field is never sent:
 * the API cannot clear a saved value.
 */
export function studyPatch(saved: StudyValues, form: StudyForm): StudyPatch {
  const patch: StudyPatch = {};
  const zone = form.timeZone.trim();
  if (zone !== '' && zone !== saved.timeZone) patch.timeZone = zone;
  for (const field of goalFields) {
    const raw = form[field].trim();
    if (raw === '') continue;
    const value = Number(raw);
    if (value !== saved[field]) patch[field] = value;
  }
  return patch;
}

/** One sentence for a failed save; an ended session links to sign-in. */
export function saveErrorText(locale: Locale, kind: string): ReactNode {
  const t = settingsText[locale];
  if (kind === 'unauthenticated')
    return createElement(
      Fragment,
      null,
      t.errors.unauthenticated,
      ' ',
      createElement(Link, { href: signInHref }, t.signIn),
    );
  if (kind === 'invalid' || kind === 'unavailable') return t.errors[kind];
  return t.errors.failed;
}
