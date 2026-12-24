// Strings for the grading queue, /admin/reviews and /admin/reviews/[id]
// (#37, 37b). The learner is never named: no string here shows a user id,
// a name or an email address. Rubric v1 criteria have labels; an unknown
// key is shown as the key itself.
export const adminReviewsCopy = {
  en: {
    title: 'Grading queue',
    intro:
      'Reviews waiting for a reviewer and automated checks that stopped. Times are in UTC.',
    loading: 'Loading the grading queue…',
    signIn: 'Sign in',
    reload: 'Reload the page',
    back: 'Back to the grading queue',
    utc: 'UTC',
    refusal: {
      unauthenticated: 'Sign in to use the grading queue.',
      forbidden: 'Only reviewers can use the grading queue.',
      unavailable: 'The grading queue is unavailable right now.',
    },
    criteria: {
      correctness: 'Correctness',
      structure_semantics: 'Structure and semantics',
      styling_responsive: 'Styling and responsiveness',
      code_quality: 'Code quality',
    },
    types: {
      project_submission: 'Project',
      check_failed: 'Failed check',
      appeal: 'Appeal',
      assignment_submission: 'Assignment submission',
    },
    states: {
      review_needed: 'Not scored yet',
      audit: 'Scored, not final',
    },
    errors: {
      review_conflict:
        'Another reviewer took this one. The list was refreshed.',
      review_forbidden:
        'You cannot work on this review. It may be held by another reviewer or be your own submission, or your reviewer role was removed.',
      review_not_found: 'This review or check no longer exists.',
      invalid_request:
        'The scores do not match the rubric. Check each score and the feedback, then try again.',
      rate_limited: 'Too many actions in one minute. Wait, then try again.',
      unavailable:
        'The grading queue is unavailable right now. Try again later.',
      unauthenticated: 'Your session has ended. Sign in again.',
    },
    queue: {
      reviewsTitle: 'Reviews',
      checksTitle: 'Checks waiting for a reviewer',
      reviewsCaption: 'Reviews by due date, earliest first',
      checksCaption: 'Stopped checks, longest waiting first',
      reviewColumn: 'Review',
      assignmentColumn: 'Assignment',
      typeColumn: 'Type',
      statusColumn: 'Status',
      dueColumn: 'Due',
      actionColumn: 'Action',
      attemptsColumn: 'Attempts',
      waitingColumn: 'Waiting since',
      claim: 'Claim',
      continue: 'Continue',
      claimedByOther: 'Claimed by another reviewer',
      start: 'Start review',
      overdue: 'Overdue',
      more: 'Showing the first 100',
      noReviews: 'No reviews are waiting.',
      noChecks: 'No checks are waiting for a reviewer.',
      pending: 'Working…',
      notReady: 'This review cannot start yet: no rubric is approved.',
    },
    review: {
      title: 'Review',
      typeLabel: 'Type',
      statusLabel: 'Status',
      dueLabel: 'Due',
      keyLabel: 'Assignment key',
      submittedLabel: 'Submitted',
      github: 'Open submission on GitHub',
      newTab: '(opens in a new tab)',
      task: 'Read the task on Elzero Web School',
      urlLabel: 'Submission URL',
      codeTitle: "The learner's code (submitted on the platform)",
      codeNote:
        "Read-only text. It is never run on this page; the check result above came from the learner's browser.",
      codeParts: { html: 'HTML', css: 'CSS', script: 'JavaScript' },
      checkStopped: (attempts: string) =>
        `The automated check stopped after ${attempts} attempts.`,
      // An assignment_submission review's check (#41 41b): the learner's own
      // browser run, unverified feedback only.
      checkBrowser: (status: 'passed' | 'failed', attempts: string) =>
        status === 'passed'
          ? `The learner's browser check (unverified feedback) met every criterion it checks, after ${attempts} attempts.`
          : `The learner's browser check (unverified feedback) found criteria that are not met, after ${attempts} attempts.`,
      checkResults: 'Last stored check results',
      checkNone: 'No check results were stored.',
      passed: 'Passed',
      failed: 'Failed',
      appeal: 'Appeal: review it independently',
      appealHint:
        'Score it from the submission alone. The first review is not shown.',
      states: {
        review_needed: 'Claimed by you, not scored yet',
        audit: 'Scored, not final',
        finalized: 'Final',
      },
      scoresTitle: 'Scores',
      scoreInvalid: (max: string) => `Enter a whole number from 0 to ${max}.`,
      total: 'Total',
      pass70:
        'Passing needs 70 or more. The final result is calculated by the server.',
      passAt: (threshold: string) =>
        `Passing needs ${threshold} or more. The final result is calculated by the server.`,
      feedbackLabel: 'Feedback (required)',
      feedbackHint: 'The learner sees this after you finalize.',
      feedbackInvalid: 'Write feedback for the learner.',
      feedbackTooLong: 'Feedback can be at most 10,000 characters.',
      charactersLeft: 'Characters remaining:',
      save: 'Save scores',
      saving: 'Saving…',
      saved: 'Scores saved. They are not final yet.',
      finalize: 'Finalize',
      finalizeHint:
        'Save the scores first. Finalize uses the saved scores and feedback.',
      changed:
        'This review changed. The page was refreshed with its current state.',
      formInvalid: 'Some scores or the feedback need a fix.',
      confirmTitle: 'Finalize this review?',
      expected: 'Expected result',
      final:
        'This is final. The learner will see the scores and feedback, and a pass awards XP.',
      confirm: 'Confirm',
      cancel: 'Back',
      finalizing: 'Finalizing…',
      finalized: 'The review is final.',
      finalizedAt: 'Finalized',
      verdict: 'Result',
      verdicts: { pass: 'Passed', fail: 'Did not pass' },
      criterionColumn: 'Criterion',
      pointsColumn: 'Points',
    },
  },
  ar: {
    title: 'قائمة التصحيح',
    intro:
      'المراجعات التي تنتظر مراجعًا والفحوصات الآلية التي توقفت. الأوقات بتوقيت UTC.',
    loading: 'جارٍ تحميل قائمة التصحيح…',
    signIn: 'سجّل الدخول',
    reload: 'أعد تحميل الصفحة',
    back: 'العودة إلى قائمة التصحيح',
    utc: 'UTC',
    refusal: {
      unauthenticated: 'سجّل الدخول لاستخدام قائمة التصحيح.',
      forbidden: 'قائمة التصحيح متاحة للمراجعين فقط.',
      unavailable: 'قائمة التصحيح غير متاحة الآن.',
    },
    criteria: {
      correctness: 'صحة الحل',
      structure_semantics: 'البنية والدلالة',
      styling_responsive: 'التنسيق والتجاوب',
      code_quality: 'جودة الكود',
    },
    types: {
      project_submission: 'مشروع',
      check_failed: 'فحص متوقف',
      appeal: 'تظلّم',
      assignment_submission: 'تسليم تكليف',
    },
    states: {
      review_needed: 'لم تُقيَّم بعد',
      audit: 'مُقيَّمة، غير نهائية',
    },
    errors: {
      review_conflict: 'أخذ مراجع آخر هذه المراجعة. حُدّثت القائمة.',
      review_forbidden:
        'لا يمكنك العمل على هذه المراجعة. ربما يتولاها مراجع آخر أو هي لتسليمك أنت، أو سُحب منك دور المراجع.',
      review_not_found: 'لم تعد هذه المراجعة أو هذا الفحص موجودًا.',
      invalid_request:
        'الدرجات لا تطابق معايير التقييم. راجع كل درجة والملاحظات، ثم حاول مرة أخرى.',
      rate_limited:
        'إجراءات كثيرة خلال دقيقة واحدة. انتظر قليلًا ثم حاول مجددًا.',
      unavailable: 'قائمة التصحيح غير متاحة الآن. حاول لاحقًا.',
      unauthenticated: 'انتهت جلستك. سجّل الدخول مرة أخرى.',
    },
    queue: {
      reviewsTitle: 'المراجعات',
      checksTitle: 'فحوصات تنتظر مراجعًا',
      reviewsCaption: 'المراجعات حسب موعد الاستحقاق، الأقرب أولًا',
      checksCaption: 'الفحوصات المتوقفة، الأطول انتظارًا أولًا',
      reviewColumn: 'المراجعة',
      assignmentColumn: 'التكليف',
      typeColumn: 'النوع',
      statusColumn: 'الحالة',
      dueColumn: 'موعد الاستحقاق',
      actionColumn: 'الإجراء',
      attemptsColumn: 'المحاولات',
      waitingColumn: 'ينتظر منذ',
      claim: 'تولَّ المراجعة',
      continue: 'تابِع',
      claimedByOther: 'يتولاها مراجع آخر',
      start: 'ابدأ المراجعة',
      overdue: 'متأخرة',
      more: 'تُعرض أول ١٠٠ فقط',
      noReviews: 'لا توجد مراجعات في الانتظار.',
      noChecks: 'لا توجد فحوصات تنتظر مراجعًا.',
      pending: 'جارٍ التنفيذ…',
      notReady: 'لا يمكن بدء هذه المراجعة الآن: لا توجد معايير تقييم معتمدة.',
    },
    review: {
      title: 'المراجعة',
      typeLabel: 'النوع',
      statusLabel: 'الحالة',
      dueLabel: 'موعد الاستحقاق',
      keyLabel: 'مفتاح التكليف',
      submittedLabel: 'تاريخ التسليم',
      github: 'افتح التسليم على GitHub',
      newTab: '(يُفتح في علامة تبويب جديدة)',
      task: 'اقرأ نص التكليف على موقع أكاديمية الزيرو',
      urlLabel: 'رابط التسليم',
      codeTitle: 'كود المتعلّم (سُلّم على المنصة)',
      codeNote:
        'نص للقراءة فقط، ولا يُشغَّل في هذه الصفحة. نتيجة الفحص أعلاه جاءت من متصفح المتعلّم.',
      codeParts: {
        html: 'كود HTML',
        css: 'كود CSS',
        script: 'كود JavaScript',
      },
      checkStopped: (attempts: string) =>
        `توقّف الفحص الآلي بعد ${attempts} محاولات.`,
      checkBrowser: (status: 'passed' | 'failed', attempts: string) =>
        status === 'passed'
          ? `فحص المتصفح الذي أجراه المتعلم (ملاحظات غير موثّقة) حقّق كل المعايير التي يفحصها، بعد ${attempts} محاولات.`
          : `فحص المتصفح الذي أجراه المتعلم (ملاحظات غير موثّقة) وجد معايير لم تتحقق، بعد ${attempts} محاولات.`,
      checkResults: 'آخر نتائج محفوظة للفحص',
      checkNone: 'لم تُحفظ نتائج للفحص.',
      passed: 'ناجح',
      failed: 'لم ينجح',
      appeal: 'تظلّم: قيّمه تقييمًا مستقلًا',
      appealHint: 'قيّمه من التسليم وحده. المراجعة الأولى غير معروضة.',
      states: {
        review_needed: 'تتولاها أنت، لم تُقيَّم بعد',
        audit: 'مُقيَّمة، غير نهائية',
        finalized: 'نهائية',
      },
      scoresTitle: 'الدرجات',
      scoreInvalid: (max: string) => `أدخل عددًا صحيحًا من ٠ إلى ${max}.`,
      total: 'المجموع',
      pass70: 'النجاح يتطلب ٧٠ أو أكثر. يحسب الخادم النتيجة النهائية.',
      passAt: (threshold: string) =>
        `النجاح يتطلب ${threshold} أو أكثر. يحسب الخادم النتيجة النهائية.`,
      feedbackLabel: 'الملاحظات (مطلوبة)',
      feedbackHint: 'يرى المتعلم هذه الملاحظات بعد اعتمادك النهائي.',
      feedbackInvalid: 'اكتب ملاحظات للمتعلم.',
      feedbackTooLong: 'الحد الأقصى للملاحظات ١٠٬٠٠٠ حرف.',
      charactersLeft: 'الأحرف المتبقية:',
      save: 'احفظ الدرجات',
      saving: 'جارٍ الحفظ…',
      saved: 'حُفظت الدرجات. لم تصبح نهائية بعد.',
      finalize: 'اعتمد نهائيًا',
      finalizeHint:
        'احفظ الدرجات أولًا. الاعتماد النهائي يستخدم الدرجات والملاحظات المحفوظة.',
      changed: 'تغيّرت هذه المراجعة. حُدّثت الصفحة بحالتها الحالية.',
      formInvalid: 'بعض الدرجات أو الملاحظات تحتاج إلى تصحيح.',
      confirmTitle: 'اعتماد هذه المراجعة نهائيًا؟',
      expected: 'النتيجة المتوقعة',
      final:
        'هذا الإجراء نهائي. سيرى المتعلم الدرجات والملاحظات، والنجاح يمنح نقاط XP.',
      confirm: 'تأكيد',
      cancel: 'رجوع',
      finalizing: 'جارٍ الاعتماد…',
      finalized: 'أصبحت المراجعة نهائية.',
      finalizedAt: 'تاريخ الاعتماد',
      verdict: 'النتيجة',
      verdicts: { pass: 'ناجح', fail: 'لم ينجح' },
      criterionColumn: 'المعيار',
      pointsColumn: 'النقاط',
    },
  },
} as const;

export type ReviewsCopy = (typeof adminReviewsCopy)['en' | 'ar'];
