import type { PlacementPracticalSubmitError } from '../api-client';
import type { Locale } from '../preferences';

// Copy for the practical part of a placement attempt (issue 117, part 117b): the
// learner's answers, read by a reviewer. Shared by the server
// view and the client form, so nothing here reads the clock or the request.
// The practical part lives beside app/placement, not in it, because the 83b
// placement folder keeps its own fixed set of files and imports.

/** What the practical form's action returns: sent, or an error that keeps
 *  every typed answer in the form. */
export type PracticalSubmitState =
  | { status: 'idle' }
  | { status: 'sent' }
  | { status: 'error'; error: PlacementPracticalSubmitError };

export const practicalText = {
  en: {
    title: 'Practical part',
    intro:
      "Answer each task in the box under it, as code or as text. A reviewer reads your answers and checks them against the task's criteria. Nothing you write here is run.",
    project: 'The project',
    questionOf: ['Task ', ' of '],
    answerLabel: (i: string) => `Your answer to task ${i}`,
    count: (used: string, max: string) => `${used} of ${max} characters`,
    send: 'Send for review',
    sending: 'Sending…',
    sendHint: 'Answer every task to send. You can send your answers once.',
    kept: 'What you write is kept in this browser until you send it, so you can close the page and come back.',
    notKept:
      'This browser cannot keep what you write. Send it before you close the page, or save a copy.',
    sentBadge: 'Waiting for review',
    sentLine: 'Sent for review. A reviewer usually answers within 3 days.',
    sentDetail:
      "You cannot change your answers now. Keep this page's link to come back to your result.",
    beforeTheory: {
      badge: 'After the theory part',
      line: 'When you submit your theory answers, the practical part opens here. A reviewer checks what you build before the result.',
    },
    thresholdNote: 'Checked by a reviewer',
    practicalMissing: {
      open: 'Not sent yet',
      sent: 'Waiting for review',
    },
    waitingLines: {
      open: [
        'The server scored your theory answers. The final result also needs your practical answers below, checked by a reviewer.',
        'The theory score is not the final result.',
        "Keep this page's link to come back to this result.",
      ],
      sent: [
        'The server scored your theory answers, and your practical answers are with a reviewer. The final result is recorded when the review is done.',
        'The theory score is not the final result.',
        "Keep this page's link to come back to this result.",
      ],
    },
    feedbackTitle: "Reviewer's feedback",
    noFeedback: 'The reviewer left no written feedback.',
    loadFailed:
      'The practical part could not be loaded right now. The server may still be starting: reload the page in a minute.',
    reload: 'Reload the page',
    outcomes: {
      invalid:
        'Some answers could not be sent. Each answer needs text and at most 60,000 characters. Your answers are still here.',
      notFound: 'This attempt was not found. Your answers were not saved.',
      notOpen:
        'These answers can no longer be sent. The page now shows where this attempt stands.',
      practicalUnavailable:
        'The practical part is not available for this attempt. Your answers were not saved.',
      rateLimited:
        'Too many tries for now. Wait a little, then send again. Your answers are still here.',
      unauthenticated:
        'Your session ended. Sign in in a new tab, then send again. Your answers are still here.',
      unavailable:
        'Could not reach the service. It may still be starting: send again in a minute. Your answers are still here.',
      failed: 'Something went wrong. Send again. Your answers are still here.',
    } satisfies Record<PlacementPracticalSubmitError, string>,
  },
  ar: {
    title: 'الجزء العملي',
    intro:
      'أجب عن كل مهمة في المربع الذي تحتها، بالكود أو بالنص. يقرأ مراجعٌ إجاباتك ويقارنها بمعايير المهمة. لا يُشغَّل أي شيء تكتبه هنا.',
    project: 'المشروع',
    questionOf: ['المهمة ', ' من '],
    answerLabel: (i: string) => `إجابتك عن المهمة ${i}`,
    count: (used: string, max: string) => `${used} من ${max} حرفًا`,
    send: 'أرسل للمراجعة',
    sending: 'جارٍ الإرسال…',
    sendHint: 'أجب عن كل المهام لتتمكن من الإرسال. ترسل إجاباتك مرة واحدة.',
    kept: 'يبقى ما تكتبه محفوظًا في هذا المتصفح حتى ترسله، فيمكنك إغلاق الصفحة والعودة إليها.',
    notKept:
      'لا يستطيع هذا المتصفح حفظ ما تكتبه. أرسله قبل إغلاق الصفحة، أو احفظ نسخة منه.',
    sentBadge: 'بانتظار المراجعة',
    sentLine: 'أُرسلت للمراجعة. عادةً يرد المراجع خلال ثلاثة أيام.',
    sentDetail:
      'لا يمكنك تغيير إجاباتك الآن. احتفظ برابط هذه الصفحة للعودة إلى نتيجتك.',
    beforeTheory: {
      badge: 'بعد الجزء النظري',
      line: 'عندما تسلّم إجاباتك النظرية يُفتح الجزء العملي هنا. يراجع مراجعٌ ما تبنيه قبل النتيجة.',
    },
    thresholdNote: 'يراجعه مراجع',
    practicalMissing: {
      open: 'لم تُرسل بعد',
      sent: 'بانتظار المراجعة',
    },
    waitingLines: {
      open: [
        'صحّح الخادم إجاباتك النظرية. النتيجة النهائية تحتاج أيضًا إجاباتك العملية أدناه بعد أن يراجعها مراجع.',
        'درجة الجزء النظري ليست النتيجة النهائية.',
        'احتفظ برابط هذه الصفحة للعودة إلى هذه النتيجة.',
      ],
      sent: [
        'صحّح الخادم إجاباتك النظرية، وإجاباتك العملية الآن لدى مراجع. تُسجَّل النتيجة النهائية عند انتهاء المراجعة.',
        'درجة الجزء النظري ليست النتيجة النهائية.',
        'احتفظ برابط هذه الصفحة للعودة إلى هذه النتيجة.',
      ],
    },
    feedbackTitle: 'ملاحظات المراجع',
    noFeedback: 'لم يكتب المراجع ملاحظات.',
    loadFailed:
      'تعذّر تحميل الجزء العملي الآن. قد يكون الخادم ما زال يبدأ: أعد تحميل الصفحة بعد دقيقة.',
    reload: 'أعد تحميل الصفحة',
    outcomes: {
      invalid:
        'تعذّر إرسال بعض الإجابات. كل إجابة تحتاج نصًا، وستين ألف حرف على الأكثر. إجاباتك ما زالت هنا.',
      notFound: 'لم يُعثر على هذه المحاولة. لم تُحفظ إجاباتك.',
      notOpen:
        'لم يعد ممكنًا إرسال هذه الإجابات. تعرض الصفحة الآن حالة هذه المحاولة.',
      practicalUnavailable:
        'الجزء العملي غير متاح لهذه المحاولة. لم تُحفظ إجاباتك.',
      rateLimited:
        'محاولات كثيرة الآن. انتظر قليلًا ثم أرسل مرة أخرى. إجاباتك ما زالت هنا.',
      unauthenticated:
        'انتهت جلستك. سجّل الدخول في نافذة جديدة ثم أرسل مرة أخرى. إجاباتك ما زالت هنا.',
      unavailable:
        'تعذّر الوصول إلى الخدمة. قد تكون ما زالت تبدأ: أرسل مرة أخرى بعد دقيقة. إجاباتك ما زالت هنا.',
      failed: 'حدث خطأ ما. أرسل مرة أخرى. إجاباتك ما زالت هنا.',
    } satisfies Record<PlacementPracticalSubmitError, string>,
  },
} satisfies Record<Locale, unknown>;

export type PracticalText = (typeof practicalText)[Locale];

/** Whole numbers in the page's digits: "20,000" / "٢٠٬٠٠٠". */
export function countNumber(locale: Locale, n: number): string {
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en').format(n);
}

type Shown = {
  text: string;
  /** Set only when the text's language is known. */
  lang?: Locale;
  dir: 'rtl' | 'ltr' | 'auto';
};

/** A placement text in the page's language. A question with an English text is
 *  written in Arabic, so both languages are known; one without it is shown as
 *  it is, whatever its language. */
export function inLanguage(
  locale: Locale,
  text: string,
  english: string | undefined,
): Shown {
  if (!english) return { text, dir: 'auto' };
  return locale === 'ar'
    ? { text, lang: 'ar', dir: 'rtl' }
    : { text: english, lang: 'en', dir: 'ltr' };
}
