import {
  resolveTimeZone,
  type PlacementAttemptResponse,
  type PlacementPracticalResponse,
  type PlacementQuestionsResponse,
} from '@elzero/shared';
import type {
  PlacementReadResult,
  PlacementStartError,
  PlacementSubmitError,
} from '../../api-client';
import type { Locale } from '../../preferences';

// Copy and pure helpers for the placement page (#83b). Shared by the server
// view and the client forms, so nothing here reads the clock, the process
// time zone or the request. No line here calls an attempt passed or failed
// unless the server returned that verdict.

/** What the start action returns to the start form: a test that opened comes
 *  back whole, because it has no address of its own (placement-test.tsx). */
export type StartState =
  | { status: 'idle' }
  | {
      status: 'started';
      attempt: PlacementAttemptResponse;
      questions: PlacementQuestionsResponse['questions'];
      /** The practical read, its prompts removed: they open after the theory. */
      practical: PlacementReadResult<PlacementPracticalResponse>;
    }
  | {
      status: 'error';
      error: PlacementStartError;
      retryEligibleAt: string | null;
    };

/** What the submit action returns to the answers form: the typed answers
 *  come back with every error, so the fields keep them. An attempt that was
 *  already submitted is not an error: it redirects to the stored result. */
export type SubmitState =
  | { status: 'idle' }
  | {
      status: 'error';
      error: Exclude<PlacementSubmitError, 'alreadySubmitted'>;
      values: Record<string, string>;
    };

/** A line with a time in it: the time goes between `before` and `after`. */
type TimeLine = { before: string; after: string };

export const placementText = {
  en: {
    title: 'Placement test',
    titlePrefix: 'Placement test: ',
    loading: 'Loading the test…',
    eyebrow: 'Platform-written test, unofficial',
    lead: 'A pass verified by the server records this stage as passed by placement. Its lessons are never marked as done.',
    stepsLabel: 'Test steps',
    steps: ['Conditions', 'Test', 'Result'],
    signIn: 'Sign in to start or continue the placement test.',
    signInAction: 'Sign in',
    notFound: 'There is no placement test for this stage.',
    backToRoadmap: 'Back to the roadmap',
    attemptNotFound: 'This attempt was not found.',
    attemptUnavailable:
      'The attempt could not be loaded right now. Try again later.',
    backToTest: 'Back to the test',
    policy: {
      title: 'How this test works',
      items: [
        'Theory part: written questions you answer here; the server scores them.',
        'Practical part: tasks that a person reviews against set criteria, when this stage has them. Nothing you write is run. You wait for that review before the final result is decided.',
        'The pass marks are shown when the attempt starts, as the server sets them.',
        'The server sets no time limit for this test, so no timer is shown.',
        'Each start draws its own questions. If you leave or reload the page before you submit, your answers are lost and the next start gives a different test, at most three times a day.',
        'After a result is recorded as not passed, a new attempt opens after a waiting time the server sets.',
      ],
    },
    start: {
      open: 'Start the test',
      dialogTitle: 'Start the placement test?',
      close: 'Close',
      resume:
        'Stay on the page until you submit: leaving or reloading it closes this test, and the next start gives different questions. You can start at most three times a day.',
      pending:
        'After you submit your theory answers, the result stays pending while a person reviews the practical part. You cannot start another attempt for this stage until that review is done.',
      confirm: 'Start the test',
      cancel: 'Cancel',
    },
    startOutcomes: {
      cooldown: {
        before: 'You can start a new attempt after ',
        after: '.',
      } as TimeLine,
      locked: {
        before: 'New attempts for this stage are paused until ',
        after: '.',
      } as TimeLine,
      notYet: 'A new attempt cannot start yet. Try again later.',
      pending:
        'Your last attempt for this stage is waiting for a person to review its practical part, so a new one cannot start until that review is done.',
      notFound: 'There is no placement test for this stage yet.',
      rateLimited: 'Too many tries for now. Wait a little, then try again.',
      unauthenticated: 'Your session ended. Sign in, then try again.',
      unavailable:
        'Could not reach the service. Wait a minute, then try again.',
      failed: 'Something went wrong. Try again.',
    },
    startedOn: 'Attempt started on ',
    submittedOn: 'Submitted on ',
    thresholds: [
      { label: 'Overall needed', note: 'From both parts together' },
      { label: 'Theory part needs', note: 'Scored by the server' },
      {
        label: 'Practical part needs',
        note: 'The practical part is not available yet',
      },
    ],
    answers: {
      title: 'Theory questions',
      notice:
        'Answers are not saved until you submit. If you leave or reload the page they are lost and the questions change.',
      questionOf: ['Question ', ' of '],
      empty: 'This test has no theory questions yet.',
      submit: 'Submit answers',
      dialogTitle: 'Submit your answers?',
      final: 'You cannot change your answers after submitting.',
      emptyOf: ' of ',
      emptyTail: ' have no answer, and an empty answer counts as incorrect.',
      confirm: 'Submit answers',
      keepEditing: 'Keep editing',
    },
    submitOutcomes: {
      invalid: 'Some answers could not be sent. Check them, then submit again.',
      notFound:
        'This test is no longer open: it was started again on another page. Your answers were not saved.',
      rateLimited:
        'Too many tries for now. Wait a little, then submit again. Your answers are still here.',
      unauthenticated:
        'Your session ended. Sign in in a new tab, then submit again. Your answers are still here.',
      unavailable:
        'Could not reach the service. Submit again; if your answers were already saved, your result will show.',
      failed: 'Something went wrong. Submit again.',
    },
    practical: {
      title: 'Practical part',
      badge: 'Not available yet',
      line: 'This stage has no practical tasks yet, so the result cannot be decided for now. Practical tasks are reviewed by a person, and you wait for that review. No code is run here.',
    },
    result: {
      title: 'Your result',
      theory: 'Theory part',
      practical: 'Practical part',
      overall: 'Overall',
      theoryMissing: 'Not available',
      practicalMissing: 'Not available yet',
      overallMissing: 'Not decided',
      waiting: 'Waiting for the practical part',
      waitingLines: [
        'The server scored your theory answers. The final result needs the practical part, which is not available yet, so this stage is not opened by placement and no points are given.',
        'The theory score is not the final result.',
        "Keep this page's link to come back to this result.",
      ],
      passed: 'Passed, verified by the server',
      passedLine: 'The server recorded your pass for this stage.',
      notPassed: 'This attempt did not pass',
      retry: {
        before: 'You can start a new attempt after ',
        after: '.',
      } as TimeLine,
    },
    // The waking panel's "couldn't load" line (183c).
    loadFailedTitle: "This placement test couldn't load",
    loadFailedBody:
      'The server answered, but this placement test could not be loaded. Try again in a moment.',
  },
  ar: {
    title: 'اختبار تحديد المستوى',
    titlePrefix: 'اختبار تحديد المستوى: ',
    loading: 'جارٍ تحميل الاختبار…',
    eyebrow: 'اختبار من إعداد المنصة، غير رسمي',
    lead: 'عند نجاح يتحقق منه الخادم تُسجَّل هذه المرحلة كمجتازة بالاختبار، ولا تُعلَّم دروسها كمكتملة.',
    stepsLabel: 'مراحل الاختبار',
    steps: ['الشروط', 'الاختبار', 'النتيجة'],
    signIn: 'سجّل الدخول لبدء اختبار تحديد المستوى أو متابعته.',
    signInAction: 'تسجيل الدخول',
    notFound: 'لا يوجد اختبار تحديد مستوى لهذه المرحلة.',
    backToRoadmap: 'العودة إلى خارطة الطريق',
    attemptNotFound: 'لم يُعثر على هذه المحاولة.',
    attemptUnavailable: 'تعذّر تحميل المحاولة الآن. حاول مرة أخرى لاحقًا.',
    backToTest: 'العودة إلى الاختبار',
    policy: {
      title: 'كيف يعمل الاختبار',
      items: [
        'الجزء النظري: أسئلة مكتوبة تجيب عنها هنا، ويصححها الخادم.',
        'الجزء العملي: مهام يراجعها شخص وفق معايير محددة، إن كانت لهذه المرحلة مهام عملية. لا يُشغَّل أي شيء تكتبه. تنتظر هذه المراجعة قبل أن تُحسم النتيجة النهائية.',
        'حدود النجاح تظهر عند بدء المحاولة، كما يحددها الخادم.',
        'لا يفرض الخادم مدة لهذا الاختبار، لذلك لا يظهر مؤقت.',
        'كل بدء يسحب أسئلة خاصة به. إن غادرت الصفحة أو أعدت تحميلها قبل التسليم تضيع إجاباتك، ويعطيك البدء التالي اختبارًا مختلفًا، بحد أقصى ثلاث مرات في اليوم.',
        'بعد تسجيل نتيجة غير ناجحة، تُفتح محاولة جديدة بعد مدة انتظار يحددها الخادم.',
      ],
    },
    start: {
      open: 'ابدأ الاختبار',
      dialogTitle: 'بدء اختبار تحديد المستوى؟',
      close: 'إغلاق',
      resume:
        'ابقَ في الصفحة حتى تسلّم: مغادرتها أو إعادة تحميلها تغلق هذا الاختبار، ويعطيك البدء التالي أسئلة مختلفة. يمكنك البدء ثلاث مرات على الأكثر في اليوم.',
      pending:
        'بعد تسليم إجاباتك النظرية تبقى النتيجة معلّقة إلى أن يراجع شخص الجزء العملي، ولا يمكنك بدء محاولة أخرى لهذه المرحلة قبل انتهاء المراجعة.',
      confirm: 'ابدأ الاختبار',
      cancel: 'إلغاء',
    },
    startOutcomes: {
      cooldown: {
        before: 'يمكنك بدء محاولة جديدة بعد ',
        after: '.',
      } as TimeLine,
      locked: {
        before: 'المحاولات الجديدة لهذه المرحلة متوقفة حتى ',
        after: '.',
      } as TimeLine,
      notYet: 'لا يمكن بدء محاولة جديدة بعد. حاول لاحقًا.',
      pending:
        'محاولتك السابقة لهذه المرحلة تنتظر أن يراجع شخص جزأها العملي، لذلك لا تبدأ محاولة جديدة قبل انتهاء المراجعة.',
      notFound: 'لا يوجد اختبار تحديد مستوى لهذه المرحلة بعد.',
      rateLimited: 'محاولات كثيرة الآن. انتظر قليلًا ثم حاول مرة أخرى.',
      unauthenticated: 'انتهت جلستك. سجّل الدخول ثم أعد المحاولة.',
      unavailable: 'تعذّر الوصول إلى الخدمة. انتظر دقيقة ثم حاول مرة أخرى.',
      failed: 'حدث خطأ ما. حاول مرة أخرى.',
    },
    startedOn: 'بدأت المحاولة في ',
    submittedOn: 'سُلِّمت في ',
    thresholds: [
      { label: 'المجموع المطلوب', note: 'من الجزأين معًا' },
      { label: 'حد الجزء النظري', note: 'يُصحَّح على الخادم' },
      { label: 'حد الجزء العملي', note: 'الجزء العملي غير متاح بعد' },
    ],
    answers: {
      title: 'الأسئلة النظرية',
      notice:
        'الإجابات لا تُحفظ قبل التسليم. إن غادرت الصفحة أو أعدت تحميلها تضيع وتتغير الأسئلة.',
      questionOf: ['السؤال ', ' من '],
      empty: 'لا توجد أسئلة نظرية في هذا الاختبار بعد.',
      submit: 'تسليم الإجابات',
      dialogTitle: 'تسليم الإجابات؟',
      final: 'لا يمكن تغيير الإجابات بعد التسليم.',
      emptyOf: ' من ',
      emptyTail: ' بلا إجابة، والسؤال بلا إجابة يُحسب خطأ.',
      confirm: 'تسليم الإجابات',
      keepEditing: 'متابعة الكتابة',
    },
    submitOutcomes: {
      invalid: 'تعذّر إرسال بعض الإجابات. راجعها ثم أعد التسليم.',
      notFound:
        'هذا الاختبار لم يعد مفتوحًا: بدأته من جديد في صفحة أخرى. لم تُحفظ إجاباتك.',
      rateLimited:
        'محاولات كثيرة الآن. انتظر قليلًا ثم أعد التسليم. إجاباتك ما زالت هنا.',
      unauthenticated:
        'انتهت جلستك. سجّل الدخول في نافذة جديدة ثم أعد التسليم. إجاباتك ما زالت هنا.',
      unavailable:
        'تعذّر الوصول إلى الخدمة. أعد التسليم؛ إن كانت إجاباتك قد حُفظت فستظهر نتيجتك.',
      failed: 'حدث خطأ ما. أعد التسليم.',
    },
    practical: {
      title: 'الجزء العملي',
      badge: 'غير متاح بعد',
      line: 'لا توجد مهام عملية لهذه المرحلة بعد، لذلك لا تُحسم النتيجة الآن. يراجع شخصٌ المهام العملية، وتنتظر هذه المراجعة. لا يُشغَّل أي كود هنا.',
    },
    result: {
      title: 'نتيجتك',
      theory: 'الجزء النظري',
      practical: 'الجزء العملي',
      overall: 'المجموع',
      theoryMissing: 'غير متاح',
      practicalMissing: 'غير متاح بعد',
      overallMissing: 'لم يُحسم',
      waiting: 'بانتظار الجزء العملي',
      waitingLines: [
        'صحّح الخادم إجاباتك النظرية. النتيجة النهائية تحتاج الجزء العملي غير المتاح بعد، لذلك لم تُفتح هذه المرحلة بالاختبار ولا تُمنح نقاط.',
        'درجة الجزء النظري ليست النتيجة النهائية.',
        'احتفظ برابط هذه الصفحة للعودة إلى هذه النتيجة.',
      ],
      passed: 'ناجح بتحقق الخادم',
      passedLine: 'سجّل الخادم نجاحك في هذه المرحلة.',
      notPassed: 'لم تجتز هذه المحاولة',
      retry: {
        before: 'يمكنك بدء محاولة جديدة بعد ',
        after: '.',
      } as TimeLine,
    },
    loadFailedTitle: 'تعذّر تحميل اختبار تحديد المستوى',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل اختبار تحديد المستوى. حاول مرة أخرى بعد قليل.',
  },
} satisfies Record<Locale, unknown>;

export type PlacementText = (typeof placementText)[Locale];

const tag = (locale: Locale) => (locale === 'ar' ? 'ar-EG' : 'en');

/** A 0–100 score or threshold as a percent: "75.5%", at most 2 decimals. */
export function percentText(locale: Locale, value: number): string {
  return new Intl.NumberFormat(tag(locale), {
    style: 'percent',
    maximumFractionDigits: 2,
  }).format(value / 100);
}

/** A theory prompt split into its question and its lettered choices. */
export type PromptChoices = {
  question: string;
  choices: { letter: string; text: string }[];
};

/**
 * The lettered choices that end a theory prompt, one per line as "A) text",
 * in order from A and at least two; null for any other prompt, which keeps
 * the free-text answer. The stored answer is the letter, so the server's
 * exact comparison (0014) never turns on spelling.
 */
export function promptChoices(prompt: string): PromptChoices | null {
  const lines = prompt.split('\n');
  const choices: PromptChoices['choices'] = [];
  while (lines.length > 0) {
    const match = /^([A-H])\) (.*\S)\s*$/.exec(lines.at(-1)!);
    if (!match) break;
    choices.unshift({ letter: match[1]!, text: match[2]! });
    lines.pop();
  }
  const question = lines.join('\n').trim();
  return question !== '' &&
    choices.length >= 2 &&
    choices.every(({ letter }, i) => letter === 'ABCDEFGH'[i])
    ? { question, choices }
    : null;
}

// Arabic count forms by Intl.PluralRules category, as countLabel on the
// roadmap: "one" and "two" are whole phrases (no digit); the other
// categories follow the number.
const arabicQuestion: Record<Intl.LDMLPluralRule, string> = {
  zero: 'سؤال',
  one: 'سؤال واحد',
  two: 'سؤالان',
  few: 'أسئلة',
  many: 'سؤالًا',
  other: 'سؤال',
};
const arabicPlural = new Intl.PluralRules('ar');

/** "3 questions" / "3 أسئلة": the question count in the locale's grammar. */
export function questionCount(locale: Locale, n: number): string {
  if (locale === 'en') return `${n} ${n === 1 ? 'question' : 'questions'}`;
  const category = arabicPlural.select(n);
  const form = arabicQuestion[category];
  return category === 'one' || category === 'two' ? form : `${n} ${form}`;
}

/**
 * A moment from the API (start, submit or retry time) in the learner's saved
 * time zone. A missing or unknown zone falls back to UTC and says so.
 */
export function momentText(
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
