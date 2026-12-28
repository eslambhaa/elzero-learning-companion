import { browserCheckOffered, resolveTimeZone } from '@elzero/shared';
import type { SubmissionError } from '../../api-client';
import type { Locale } from '../../preferences';

// Copy and pure helpers for the assignment page (#83a). Shared by the server
// view and the client form, so nothing here reads the clock, the process time
// zone or the request. A submission is only ever "submitted, unverified": no
// line here says it passed or was verified.

/** What the code submit action returns to the editor (0044). */
export type CodeSubmitResult =
  { ok: true; submissionId: string } | { ok: false; error: SubmissionError };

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
      // The finalized human review decides; nothing else changes the status.
      accepted: 'Reviewed: pass mark reached',
      notAccepted: 'Reviewed: below the pass mark',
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
      code: 'Code',
      codeOnPlatform: 'Written and submitted on this platform',
      notVerified:
        'A submission is never verified automatically, and submitting alone is not a pass.',
      noResults:
        'Your submission goes to a human reviewer. Check and review results show here after you submit.',
    },
    review: {
      title: 'Human review',
      text: 'This course has no automatic check here. A human reviewer reviews your link.',
    },
    group: {
      title: 'Assignments in this group',
    },
    // On-platform tasks (0044): our own exercise, solved in the editor.
    task: {
      title: 'Your task',
      checks: 'What the check looks for',
      notOnPlatform:
        'This assignment is not on the platform yet. Read it on its source, solve it in your own repository and submit a GitHub link.',
      original: 'Original assignment on ',
      optionalLink: 'Optional: also send a GitHub link',
    },
    // The learner's check and review results (#41 41b). A browser check is
    // unverified feedback; only the human review decides.
    results: {
      title: 'Check and review results',
      failed:
        'Your check and review results could not be loaded right now. Reload the page later.',
      check: {
        title: 'Browser check',
        unverified:
          'Unverified feedback from your browser: it never passes the assignment. A human reviewer decides.',
        none: 'No browser check has run on your latest submission yet.',
        running:
          'Your last check has not finished. Run it again from the check on this page.',
        // An on-platform task (0044): Run is local after a reload.
        runningOnPlatform:
          'Your last check has not finished. Submit your code again to check it.',
        met: 'Your last check met every criterion it checks.',
        notMet: 'Your last check found criteria that are not met yet.',
        stopped:
          'Your last check stopped after several tries and went to a human reviewer.',
        criterionMet: 'Met',
        criterionNotMet: 'Not met',
        checkedOn: (date: string) => `Checked on ${date}`,
      },
      review: {
        title: 'Human review',
        none: 'No human review has started for this assignment yet.',
        waiting: (hours: string) =>
          `Waiting for a reviewer. The target is a reply within ${hours} hours.`,
        audit: 'A reviewer scored your work and is finishing the review.',
        pass: 'Your submission reached the pass mark in the human review.',
        fail: 'Below the pass mark for now. Read the feedback, improve your work and submit again.',
        total: (total: string, max: string) => `Score: ${total} / ${max}`,
        threshold: (points: string) => `A pass needs ${points} or more.`,
        points: (got: string, max: string) => `${got} / ${max}`,
        feedback: "Reviewer's feedback",
        appeal: 'This is a second, independent review that you asked for.',
        finalizedOn: (date: string) => `Reviewed on ${date}`,
        criteria: {
          correctness: 'Correctness',
          structure_semantics: 'Structure and semantics',
          styling_responsive: 'Styling and responsiveness',
          code_quality: 'Code quality',
        },
      },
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
      accepted: 'مقبول بعد المراجعة',
      notAccepted: 'روجع، ولم يُقبل بعد',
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
      code: 'الكود',
      codeOnPlatform: 'كُتب وسُلّم على هذه المنصة',
      notVerified: 'لا يُوثَّق التسليم تلقائيًا، والتسليم وحده ليس نجاحًا.',
      noResults:
        'يذهب تسليمك إلى مراجع بشري. تظهر نتائج الفحص والمراجعة هنا بعد التسليم.',
    },
    review: {
      title: 'مراجعة بشرية',
      text: 'لا يوجد فحص آلي لهذا المسار هنا. يراجع رابطك مراجع بشري.',
    },
    group: {
      title: 'تكليفات هذه المجموعة',
    },
    task: {
      title: 'المطلوب منك',
      checks: 'ما يتحقق منه الفحص',
      notOnPlatform:
        'هذا التكليف غير متاح على المنصة بعد. اقرأه على مصدره، وحلّه في مستودعك، ثم سلّم رابط GitHub.',
      original: 'التكليف الأصلي على ',
      optionalLink: 'اختياري: أرسل رابط GitHub أيضًا',
    },
    results: {
      title: 'نتائج الفحص والمراجعة',
      failed: 'تعذّر تحميل نتائج الفحص والمراجعة الآن. أعد تحميل الصفحة لاحقًا.',
      check: {
        title: 'فحص المتصفح',
        unverified:
          'ملاحظات غير موثّقة من متصفحك: لا تعني نجاح التكليف أبدًا. القرار لمراجع بشري.',
        none: 'لم يُجرَ فحص في المتصفح على آخر تسليم لك بعد.',
        running: 'لم ينتهِ فحصك الأخير. أعد تشغيله من الفحص في هذه الصفحة.',
        runningOnPlatform: 'لم ينتهِ فحصك الأخير. سلّم الكود مرة أخرى لفحصه.',
        met: 'حقّق فحصك الأخير كل المعايير التي يفحصها.',
        notMet: 'وجد فحصك الأخير معايير لم تتحقق بعد.',
        stopped: 'توقّف فحصك الأخير بعد عدة محاولات وذهب إلى مراجع بشري.',
        criterionMet: 'متحقّق',
        criterionNotMet: 'غير متحقّق',
        checkedOn: (date: string) => `تاريخ الفحص: ${date}`,
      },
      review: {
        title: 'المراجعة البشرية',
        none: 'لم تبدأ مراجعة بشرية لهذا التكليف بعد.',
        waiting: (hours: string) =>
          `في انتظار مراجع. الهدف أن يصلك الرد خلال ${hours} ساعة.`,
        audit: 'قيّم المراجع عملك ويُنهي المراجعة الآن.',
        pass: 'نجح تسليمك في المراجعة البشرية.',
        fail: 'لم ينجح بعد. اقرأ الملاحظات وحسّن عملك ثم سلّم مرة أخرى.',
        total: (total: string, max: string) => `الدرجة: ${total} من ${max}`,
        threshold: (points: string) => `النجاح يحتاج ${points} أو أكثر.`,
        points: (got: string, max: string) => `${got} من ${max}`,
        feedback: 'ملاحظات المراجع',
        appeal: 'هذه مراجعة ثانية مستقلة طلبتها.',
        finalizedOn: (date: string) => `تاريخ المراجعة: ${date}`,
        criteria: {
          correctness: 'صحة الحل',
          structure_semantics: 'البنية ودلالة العناصر',
          styling_responsive: 'التنسيق والتجاوب',
          code_quality: 'جودة الكود',
        },
      },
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
 * its own check definition (the local smoke fixture, #125 JavaScript). Other
 * courses get a human-review note instead. The API refuses a check job by
 * the same shared rule (#41 41b).
 */
export function hasBrowserCheck(
  courseKey: string,
  assignmentKey: string,
): boolean {
  return browserCheckOffered(courseKey, assignmentKey);
}
