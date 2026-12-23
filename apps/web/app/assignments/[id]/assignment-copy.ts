import { assignmentCheckCatalog, resolveTimeZone } from '@elzero/shared';
import type { SubmissionError } from '../../api-client';
import type { Locale } from '../../preferences';

// Copy and pure helpers for the assignment page (#83a). Shared by the server
// view and the client form, so nothing here reads the clock, the process time
// zone or the request. A submission is only ever "submitted, unverified": no
// line here says it passed or was verified.

/** What the submit action returns to the form. */
export type SubmitState =
  | { status: 'idle' }
  | { status: 'saved' }
  | { status: 'error'; error: SubmissionError; value: string };

export const assignmentText = {
  en: {
    title: 'Assignment',
    loading: 'Loading the assignment…',
    signIn: 'Sign in to view and submit this assignment.',
    signInAction: 'Sign in',
    errors: {
      notFound: 'This assignment was not found.',
      locked: 'Complete the earlier stages first to open this assignment.',
      unavailable:
        'The assignment could not be loaded right now. Try again later.',
    },
    backToRoadmap: 'Back to the roadmap',
    lessons: 'Lessons',
    status: {
      none: 'Not submitted yet',
      submitted: 'Submitted, unverified',
    },
    source: {
      read: 'Read the assignment on ',
      retrieved: (date: string) => `Retrieved from the source on ${date}`,
      missing: 'The link to the assignment text is not available yet.',
      only: 'The assignment text lives on the original source only and is not copied here.',
    },
    newTab: '(opens in a new tab)',
    card: {
      title: 'Your submission',
      empty: 'There is no submission for this assignment yet.',
      link: 'Link',
      submittedOn: 'Submitted on',
      notVerified:
        'A GitHub link is never verified automatically, and a submission alone is not a pass.',
      noResults:
        'Your link goes to a human reviewer. Check and review results are not shown on this page yet.',
    },
    review: {
      title: 'Human review',
      text: 'This course has no automatic check here. A human reviewer reviews your link.',
    },
    group: {
      title: 'Assignments in this group',
    },
    form: {
      title: 'Submit a GitHub link',
      notice:
        'The link is recorded as an unverified submission. GitHub links are never verified automatically, and submitting is not a pass.',
      label: 'GitHub repository link',
      hintStart: 'The link starts with ',
      hintEnd: ' and points to a repository.',
      submit: 'Submit link',
      submitAgain: 'Submit a new link',
    },
    outcomes: {
      saved: 'Your link was saved as an unverified submission.',
      invalid:
        'Enter a GitHub repository link that starts with https://github.com/.',
      accessUnknown:
        'This stage cannot take your link right now. Your link was not saved.',
      locked: 'Complete the earlier stages first. Your link was not saved.',
      notFound: 'This assignment was not found. Your link was not saved.',
      rateLimited: 'Too many submissions for now. Try again later.',
      conflict: 'The link could not be saved. Send it again.',
      unauthenticated: 'Your session ended. Sign in, then try again.',
      unavailable:
        'Could not reach the service. Check your connection, then try again. Your link is not saved yet.',
      failed: 'Something went wrong. Try again.',
    },
    // The waking panel's "couldn't load" line (183c).
    loadFailedTitle: "This assignment couldn't load",
    loadFailedBody:
      'The server answered, but this assignment could not be loaded. Try again in a moment.',
  },
  ar: {
    title: 'التكليف',
    loading: 'جارٍ تحميل التكليف…',
    signIn: 'سجّل الدخول لعرض هذا التكليف وتسليمه.',
    signInAction: 'تسجيل الدخول',
    errors: {
      notFound: 'لم يُعثر على هذا التكليف.',
      locked: 'أكمل المراحل السابقة أولًا لفتح هذا التكليف.',
      unavailable: 'تعذّر تحميل التكليف الآن. حاول مرة أخرى لاحقًا.',
    },
    backToRoadmap: 'العودة إلى خارطة الطريق',
    lessons: 'الدروس',
    status: {
      none: 'لم يُسلَّم بعد',
      submitted: 'مُسلَّم، غير موثّق',
    },
    source: {
      read: 'اقرأ نص التكليف على ',
      retrieved: (date: string) => `تاريخ الجلب من المصدر: ${date}`,
      missing: 'رابط نص التكليف غير متاح بعد.',
      only: 'نص التكليف موجود على المصدر الأصلي فقط، ولا يُنسخ هنا.',
    },
    newTab: '(يفتح في نافذة جديدة)',
    card: {
      title: 'تسليمك',
      empty: 'لا يوجد تسليم لهذا التكليف بعد.',
      link: 'الرابط',
      submittedOn: 'تاريخ التسليم',
      notVerified: 'رابط GitHub لا يُوثَّق تلقائيًا، والتسليم وحده ليس نجاحًا.',
      noResults:
        'يذهب رابطك إلى مراجع بشري. نتائج الفحص والمراجعة لا تظهر في هذه الصفحة بعد.',
    },
    review: {
      title: 'مراجعة بشرية',
      text: 'لا يوجد فحص آلي لهذا المسار هنا. يراجع رابطك مراجع بشري.',
    },
    group: {
      title: 'تكليفات هذه المجموعة',
    },
    form: {
      title: 'تسليم رابط GitHub',
      notice:
        'يُسجَّل الرابط كتسليم غير موثّق. لا نوثّق روابط GitHub تلقائيًا، ولا يعني التسليم النجاح.',
      label: 'رابط المستودع على GitHub',
      hintStart: 'يبدأ الرابط بـ ',
      hintEnd: ' ويشير إلى مستودع.',
      submit: 'تسليم الرابط',
      submitAgain: 'تسليم رابط جديد',
    },
    outcomes: {
      saved: 'حُفظ رابطك كتسليم غير موثّق.',
      invalid: 'أدخل رابط مستودع على GitHub يبدأ بـ https://github.com/.',
      accessUnknown: 'لا تستقبل هذه المرحلة رابطك الآن. لم يُحفظ رابطك.',
      locked: 'أكمل المراحل السابقة أولًا. لم يُحفظ رابطك.',
      notFound: 'لم يُعثر على هذا التكليف. لم يُحفظ رابطك.',
      rateLimited: 'عدد التسليمات كبير الآن. حاول لاحقًا.',
      conflict: 'تعذّر حفظ الرابط. أرسله مرة أخرى.',
      unauthenticated: 'انتهت جلستك. سجّل الدخول ثم أعد المحاولة.',
      unavailable:
        'تعذّر الوصول إلى الخدمة. تحقّق من اتصالك ثم حاول مرة أخرى. لم يُحفظ رابطك بعد.',
      failed: 'حدث خطأ ما. حاول مرة أخرى.',
    },
    loadFailedTitle: 'تعذّر تحميل هذا التكليف',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل هذا التكليف. حاول مرة أخرى بعد قليل.',
  },
} satisfies Record<Locale, unknown>;

/** The URL prefix every submitted link starts with, shown left to right. */
export const githubPrefix = 'https://github.com/';

const tag = (locale: Locale) => (locale === 'ar' ? 'ar-EG' : 'en');

/** A lesson range, as the lesson page writes it: "86–93" (en dash). */
export const rangeText = (first: number, last: number) => `${first}–${last}`;

/**
 * The day the source page was read ('YYYY-MM-DD'), as a calendar date. It is
 * built from its UTC parts and formatted in UTC, so the process time zone
 * never moves it to the day before or after.
 */
export function retrievedOnText(locale: Locale, day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(tag(locale), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year!, month! - 1, date!)));
}

/**
 * When the submission was saved, in the learner's saved time zone. A missing
 * or unknown zone falls back to UTC and says so.
 */
export function submittedOnText(
  locale: Locale,
  iso: string,
  timeZone: string | null,
): string {
  const zone = resolveTimeZone(timeZone);
  const text = new Intl.DateTimeFormat(tag(locale), {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: zone,
  }).format(new Date(iso));
  if (zone !== 'UTC') return text;
  return locale === 'en' ? `${text} (UTC)` : `${text} (بتوقيت UTC)`;
}

/**
 * Whether the next submit reuses the last idempotency key. Only after a try
 * that may have reached the API (unavailable or failed) with the same text:
 * the API then returns the stored submission instead of saving it twice. Any
 * other outcome, or a changed link, gets a new key.
 */
export function keepSubmissionKey(
  lastError: SubmissionError | null,
  sameValue: boolean,
): boolean {
  return sameValue && (lastError === 'unavailable' || lastError === 'failed');
}

/**
 * Whether the page shows the browser check runner (#41, S4): only for the
 * HTML and CSS courses, whose generic criteria it checks, or for a key with
 * its own check definition (the local smoke fixture). Other courses get a
 * human-review note instead.
 */
export function hasBrowserCheck(
  courseKey: string,
  assignmentKey: string,
): boolean {
  return (
    courseKey === 'html' ||
    courseKey === 'css' ||
    assignmentCheckCatalog.definitions.some(
      (definition) => definition.assignmentKey === assignmentKey,
    )
  );
}
