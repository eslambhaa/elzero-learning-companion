// Strings for /admin/analytics (#39, part 39b). Placeholders in braces are
// filled in by the view with the fill helper of the actions copy: {min} and
// {max} come from the response's minCell, {days} from its inactiveDays,
// {weeks} from the selector, {date} from a cohort's week start, and the
// retention note's {one} {a} {b} {two} {c} {d} are its example day numbers.
// Every number is formatted for the locale.
// Arabic counts: optionFew is for 3 to 10 weeks (plural noun) and optionMany
// for 11 to 99 (singular accusative); «{days} يومًا» assumes inactiveDays is
// from 11 to 99 and needs another wording if it ever drops to 10 or below.
export const adminAnalyticsCopy = {
  en: {
    title: 'Analytics',
    loading: 'Loading analytics…',
    reload: 'Reload the page',
    utc: 'UTC',
    weekOf: 'Week of {date}',
    weeks: {
      label: 'Signup weeks',
      optionFew: 'Last {weeks} complete weeks',
      optionMany: 'Last {weeks} complete weeks',
      submit: 'Show',
    },
    errors: {
      rateLimited:
        'This page was loaded too many times. Wait a minute, then reload.',
      analyticsUnavailable:
        'The figures cannot be computed right now because the published content is being changed. Try again later.',
      unavailable: 'Analytics is unavailable right now. Try again later.',
    },
    cells: {
      fewer: 'fewer than {min}',
      hidden: 'hidden',
      pending: 'Pending',
      notShown: 'not shown',
    },
    overview: {
      heading: 'About these figures',
      generated: 'Computed at {time}.',
      cohorts:
        'Cohorts are signup weeks in UTC, starting on Monday. Staff accounts are left out.',
      onLoad:
        'Nothing is stored: the figures are computed on each load, and an admin can load them {loads} times per minute.',
      small:
        'Any count from {low} to {max} reads “{fewer}”. With few learners, most cells read this way.',
      learningAction:
        'A learning action is completing a lesson or submitting an assignment.',
      activity:
        'Activity means completing a lesson, submitting an assignment, starting or submitting the placement test, or starting a study session.',
      dropped:
        'A learner has dropped a stage after {days} days with no activity in it.',
      legend: 'What the labels mean',
      pending: 'The period has not ended yet, so the figure is not final.',
      hidden:
        'Hidden because it could reveal a small count; the true count can be {min} or more.',
      notShown:
        'A rate is left out when either of its counts is below {min}, including 0. A retention week missing from the figures reads the same way.',
    },
    activation: {
      heading: 'Activation',
      caption: 'Activation by signup week (UTC), oldest first',
      week: 'Signup week',
      signedUp: 'Signed up',
      anyAction: 'Any learning action',
      activated: 'Activated within 7 days',
      rate: 'Activation rate',
      onboarding: 'Onboarding completed',
      definition:
        'A learner is activated by a completed lesson or a submitted assignment within 7 days of signing up.',
      onboardingNote:
        'Onboarding completed is reported beside the funnel and is not a step of it.',
      total: 'Total of shown weeks',
      totalNote:
        'The total adds only the cells shown above: cells marked “{fewer}”, “{hidden}” or “{pending}” are left out, so it can be lower than the true count.',
      totalRate:
        'The total activation rate uses only weeks whose 7 days have passed for every member.',
      empty: 'No learners signed up in the last {weeks} complete weeks.',
    },
    retention: {
      heading: 'Retention',
      caption: 'Retention by signup week (UTC), oldest first',
      week: 'Signup week',
      size: 'Cohort size',
      offset: 'Week {n}',
      note: 'Week {one} is days {a} to {b} after the learner’s own signup, week {two} is days {c} to {d}, and so on, with activity as described above. Each cell shows the learners active in that week, then their rate.',
      empty: 'No learners signed up in the last {weeks} complete weeks.',
    },
    stages: {
      heading: 'Stage dropout',
      version: 'Published version: {label}',
      caption: 'Dropout by stage of the published version, in roadmap order',
      stage: 'Stage',
      reached: 'Reached',
      finished: 'Finished',
      inProgress: 'In progress',
      dropped: 'Dropped (no activity in {days} days)',
      rate: 'Dropout rate',
      excluded:
        'Learners counted only on another content version (not included above): {cell}',
      noVersion:
        'No content version is published, so there are no stage figures.',
      noStages: 'The published version has no stages.',
    },
  },
  ar: {
    title: 'التحليلات',
    loading: 'جارٍ تحميل التحليلات…',
    reload: 'أعد تحميل الصفحة',
    utc: 'UTC',
    weekOf: 'أسبوع {date}',
    weeks: {
      label: 'أسابيع التسجيل',
      optionFew: 'آخر {weeks} أسابيع مكتملة',
      optionMany: 'آخر {weeks} أسبوعًا مكتملًا',
      submit: 'اعرض',
    },
    errors: {
      rateLimited: 'حُمّلت هذه الصفحة مرات كثيرة. انتظر دقيقة، ثم أعد التحميل.',
      analyticsUnavailable:
        'لا يمكن حساب الأرقام الآن لأن المحتوى المنشور قيد التغيير. حاول مرة أخرى لاحقًا.',
      unavailable: 'التحليلات غير متاحة الآن. حاول مرة أخرى لاحقًا.',
    },
    cells: {
      fewer: 'أقل من {min}',
      hidden: 'مخفي',
      pending: 'لم يكتمل بعد',
      notShown: 'غير معروض',
    },
    overview: {
      heading: 'عن هذه الأرقام',
      generated: 'حُسبت في {time}.',
      cohorts:
        'المجموعات هي أسابيع التسجيل بتوقيت UTC، وتبدأ يوم الاثنين. حسابات فريق العمل مستبعدة.',
      onLoad:
        'لا يُخزَّن شيء: تُحسب الأرقام عند كل تحميل، ويمكن للمشرف تحميلها {loads} مرات في الدقيقة.',
      small:
        'أي عدد من {low} إلى {max} يظهر «{fewer}». ومع قلة المتعلمين تظهر معظم الخلايا هكذا.',
      learningAction: 'إجراء التعلّم هو إكمال درس أو تسليم مهمة.',
      activity:
        'النشاط هو إكمال درس، أو تسليم مهمة، أو بدء اختبار تحديد المستوى أو تسليمه، أو بدء جلسة مذاكرة.',
      dropped: 'يُعد المتعلم متسربًا من مرحلة بعد {days} يومًا بلا نشاط فيها.',
      legend: 'معاني التسميات',
      pending: 'لم تنتهِ المدة بعد، فالرقم ليس نهائيًا.',
      hidden:
        'أُخفي لأنه قد يكشف عددًا صغيرًا، وقد يكون العدد الحقيقي {min} أو أكثر.',
      notShown:
        'يُترك المعدل حين يكون أحد عدديه أقل من {min}، بما في ذلك الصفر. ويظهر هكذا أيضًا أسبوع استمرار غير موجود في الأرقام.',
    },
    activation: {
      heading: 'التفعيل',
      caption: 'التفعيل حسب أسبوع التسجيل (UTC)، الأقدم أولًا',
      week: 'أسبوع التسجيل',
      signedUp: 'المسجّلون',
      anyAction: 'أي إجراء تعلّم',
      activated: 'المفعَّلون خلال ٧ أيام',
      rate: 'معدل التفعيل',
      onboarding: 'أكملوا الإعداد الأولي',
      definition:
        'يُفعَّل المتعلم بإكمال درس أو تسليم مهمة خلال ٧ أيام من تسجيله.',
      onboardingNote:
        'يُعرض إكمال الإعداد الأولي بجانب مسار التفعيل، وليس خطوة فيه.',
      total: 'مجموع الأسابيع المعروضة',
      totalNote:
        'يجمع المجموع الخلايا المعروضة أعلاه فقط: تُستبعد الخلايا المكتوب فيها «{fewer}» أو «{hidden}» أو «{pending}»، فقد يكون أقل من العدد الحقيقي.',
      totalRate:
        'يستخدم معدل التفعيل الإجمالي الأسابيع التي مرت أيامها السبعة على كل أعضائها فقط.',
      empty: 'لم يسجّل أي متعلم في الأسابيع المكتملة المختارة ({weeks}).',
    },
    retention: {
      heading: 'الاستمرار',
      caption: 'الاستمرار حسب أسبوع التسجيل (UTC)، الأقدم أولًا',
      week: 'أسبوع التسجيل',
      size: 'حجم المجموعة',
      offset: 'الأسبوع {n}',
      note: 'الأسبوع {one} هو الأيام من {a} إلى {b} بعد تسجيل المتعلم نفسه، والأسبوع {two} من {c} إلى {d}، وهكذا، والنشاط كما وُصف أعلاه. تعرض كل خلية المتعلمين النشطين في ذلك الأسبوع، ثم نسبتهم.',
      empty: 'لم يسجّل أي متعلم في الأسابيع المكتملة المختارة ({weeks}).',
    },
    stages: {
      heading: 'التسرب من المراحل',
      version: 'النسخة المنشورة: {label}',
      caption: 'التسرب حسب مراحل النسخة المنشورة، بترتيب خارطة الطريق',
      stage: 'المرحلة',
      reached: 'وصلوا',
      finished: 'أنهوا',
      inProgress: 'قيد التقدم',
      dropped: 'تسربوا (بلا نشاط منذ {days} يومًا)',
      rate: 'معدل التسرب',
      excluded:
        'متعلمون محسوبون على نسخة محتوى أخرى فقط (غير مشمولين أعلاه): {cell}',
      noVersion: 'لا توجد نسخة محتوى منشورة، لذا لا توجد أرقام للمراحل.',
      noStages: 'النسخة المنشورة لا تحتوي على مراحل.',
    },
  },
} as const;

export type AdminAnalyticsCopy = (typeof adminAnalyticsCopy)['en'];
