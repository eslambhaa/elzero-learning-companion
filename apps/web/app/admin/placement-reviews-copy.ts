import type { ReviewError } from '../api-client';
import type { Locale } from '../preferences';

// Strings for the placement practicals on /admin/reviews and their review
// page /admin/reviews/placement/[attemptId] (issue 117, part 117b). The learner is
// never named: no string here shows a user id, a name or an email address.
// Times are in UTC, as on the rest of the grading queue.
export const adminPlacementReviewsCopy = {
  en: {
    queue: {
      title: 'Placement practicals',
      caption: 'Placement practicals by due date, earliest first',
      attemptColumn: 'Attempt',
      stageColumn: 'Stage',
      statusColumn: 'Status',
      dueColumn: 'Due',
      actionColumn: 'Action',
      states: { review_needed: 'Not claimed', claimed: 'Claimed by you' },
      claim: 'Claim',
      open: 'Open',
      overdue: 'Overdue',
      empty: 'No placement practicals are waiting.',
      unavailable:
        'The placement practicals could not be loaded right now. The server may still be starting.',
      reload: 'Reload the page',
      pending: 'Working…',
      more: 'Showing the first 50',
    },
    review: {
      title: 'Placement practical',
      factsTitle: 'Attempt',
      attemptLabel: 'Attempt',
      stageLabel: 'Stage',
      dueLabel: 'Due',
      statusLabel: 'Status',
      claimed: 'Claimed by you',
      utc: 'UTC',
      taskOf: ['Task ', ' of '],
      promptLabel: 'Task',
      answerLabel: "Learner's answer",
      answerHint: 'Shown as plain text, left to right. Nothing here is run.',
      projectText: 'Show the text of the project',
      projectHint:
        'The files are shown as plain text. The preview shows the pages in a closed frame without network.',
      hidden: (n: string) =>
        `This answer has ${n} hidden direction or invisible characters. Each one is shown as its code in brackets, for example [U+202E], so it cannot reorder the text.`,
      criteriaLegend: 'Criteria met',
      noCriteria: 'This task has no criteria.',
      score: 'Score',
      scoreHint:
        'A preview only. The server calculates the score and the result when you finalize.',
      feedbackLabel: 'Feedback for the learner (optional)',
      feedbackHint:
        'The learner sees this after you finalize. They never see your name or the ticked criteria.',
      charactersLeft: 'Characters remaining:',
      feedbackTooLong: 'Feedback can be at most 10,000 characters.',
      release: 'Release',
      releaseHint: 'Release puts the review back in the queue for anyone.',
      finalize: 'Finalize',
      confirmTitle: 'Finalize this review?',
      final: "This can't be changed later.",
      finalDetail:
        'The learner will see the result and your feedback. A pass opens the stage by placement.',
      confirm: 'Finalize',
      cancel: 'Back',
      working: 'Working…',
      finalizing: 'Finalizing…',
      finalized: 'The review is final.',
      verdict: 'Result',
      verdicts: { pass: 'Passed', fail: 'Did not pass' },
      back: 'Back to the grading queue',
    },
    errors: {
      review_conflict:
        'This review changed: another reviewer may hold it, or it is final. The page was refreshed.',
      review_forbidden:
        'You cannot work on this review. You may not hold it, it may be your own attempt, or your reviewer role was removed.',
      review_not_found: 'This review no longer exists.',
      invalid_request:
        'The ticked criteria or the feedback do not match this review. Check them, then try again.',
      rate_limited: 'Too many actions in one minute. Wait, then try again.',
      unavailable:
        'The service is unavailable right now. It may still be starting: try again in a minute.',
      unauthenticated: 'Your session has ended. Sign in again.',
    } satisfies Record<ReviewError, string>,
    signIn: 'Sign in',
    reload: 'Reload the page',
  },
  ar: {
    queue: {
      title: 'الأجزاء العملية لاختبارات تحديد المستوى',
      caption:
        'الأجزاء العملية لاختبارات تحديد المستوى حسب موعد التسليم، الأقرب أولًا',
      attemptColumn: 'المحاولة',
      stageColumn: 'المرحلة',
      statusColumn: 'الحالة',
      dueColumn: 'الموعد',
      actionColumn: 'الإجراء',
      states: { review_needed: 'غير محجوزة', claimed: 'محجوزة لك' },
      claim: 'احجز',
      open: 'افتح',
      overdue: 'متأخرة',
      empty: 'لا توجد أجزاء عملية بانتظار المراجعة.',
      unavailable:
        'تعذّر تحميل الأجزاء العملية الآن. قد يكون الخادم ما زال يبدأ.',
      reload: 'أعد تحميل الصفحة',
      pending: 'جارٍ التنفيذ…',
      more: 'تظهر أول خمسين فقط',
    },
    review: {
      title: 'جزء عملي لاختبار تحديد المستوى',
      factsTitle: 'المحاولة',
      attemptLabel: 'المحاولة',
      stageLabel: 'المرحلة',
      dueLabel: 'الموعد',
      statusLabel: 'الحالة',
      claimed: 'محجوزة لك',
      utc: 'UTC',
      taskOf: ['المهمة ', ' من '],
      promptLabel: 'المهمة',
      answerLabel: 'إجابة المتعلّم',
      answerHint: 'تظهر نصًا عاديًا من اليسار إلى اليمين. لا يُشغَّل أي شيء هنا.',
      projectText: 'اعرض نص المشروع',
      projectHint:
        'تظهر الملفات نصًا عاديًا. وتعرض المعاينة الصفحات داخل frame مغلق بلا شبكة.',
      hidden: (n: string) =>
        `في هذه الإجابة ${n} من رموز الاتجاه أو الرموز غير المرئية. يظهر كل رمز برمزه بين قوسين، مثل [U+202E]، فلا يغيّر ترتيب النص.`,
      criteriaLegend: 'المعايير المتحققة',
      noCriteria: 'لا معايير لهذه المهمة.',
      score: 'الدرجة',
      scoreHint:
        'معاينة فقط. يحسب الخادم الدرجة والنتيجة عند الاعتماد النهائي.',
      feedbackLabel: 'ملاحظات للمتعلّم (اختيارية)',
      feedbackHint:
        'يرى المتعلّم هذه الملاحظات بعد الاعتماد النهائي، ولا يرى اسمك ولا المعايير التي حدّدتها.',
      charactersLeft: 'الأحرف المتبقية:',
      feedbackTooLong: 'الملاحظات عشرة آلاف حرف على الأكثر.',
      release: 'أعِدها إلى القائمة',
      releaseHint: 'الإعادة تجعل المراجعة متاحة في القائمة لأي مراجع.',
      finalize: 'اعتماد نهائي',
      confirmTitle: 'اعتماد هذه المراجعة نهائيًا؟',
      final: 'لا يمكن تغيير هذا لاحقًا.',
      finalDetail:
        'سيرى المتعلّم النتيجة وملاحظاتك. النجاح يفتح المرحلة باختبار تحديد المستوى.',
      confirm: 'اعتماد نهائي',
      cancel: 'رجوع',
      working: 'جارٍ التنفيذ…',
      finalizing: 'جارٍ الاعتماد…',
      finalized: 'اعتُمدت المراجعة نهائيًا.',
      verdict: 'النتيجة',
      verdicts: { pass: 'ناجح', fail: 'لم ينجح' },
      back: 'العودة إلى قائمة التصحيح',
    },
    errors: {
      review_conflict:
        'تغيّرت هذه المراجعة: ربما حجزها مراجع آخر أو اعتُمدت. حُدّثت الصفحة.',
      review_forbidden:
        'لا يمكنك العمل على هذه المراجعة. ربما لست من يحجزها، أو هي محاولتك أنت، أو أُزيل دور المراجع منك.',
      review_not_found: 'لم تعد هذه المراجعة موجودة.',
      invalid_request:
        'المعايير المحددة أو الملاحظات لا تطابق هذه المراجعة. راجعها ثم حاول مرة أخرى.',
      rate_limited: 'إجراءات كثيرة خلال دقيقة. انتظر ثم حاول مرة أخرى.',
      unavailable:
        'الخدمة غير متاحة الآن. قد تكون ما زالت تبدأ: حاول مرة أخرى بعد دقيقة.',
      unauthenticated: 'انتهت جلستك. سجّل الدخول مرة أخرى.',
    } satisfies Record<ReviewError, string>,
    signIn: 'سجّل الدخول',
    reload: 'أعد تحميل الصفحة',
  },
} satisfies Record<Locale, unknown>;

export type PlacementReviewsCopy = (typeof adminPlacementReviewsCopy)[Locale];
