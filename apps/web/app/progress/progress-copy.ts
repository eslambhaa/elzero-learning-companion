import { dashboardText } from '../dashboard/dashboard-copy';
import type { Locale } from '../preferences';

// Progress page copy (#82b, Figma Progress frames). It names only what the
// API returns: completion, default-weighted completion, self-reported and
// submitted evidence, stage access totals and the stated stage contents.
// Per-stage status and scores are named as not shown, never invented.
export const progressText = {
  en: {
    eyebrow: 'Transparent progress',
    title: 'Progress and skill evidence',
    description:
      'Simple and weighted progress are shown separately, and what you reported yourself is kept apart from what is verified.',
    releaseChip: 'Content release:',
    noRelease: dashboardText.en.noRelease,
    notAvailable: dashboardText.en.notAvailable,
    signInAction: dashboardText.en.signInAction,
    summaryTitle: 'Progress summary',
    weightedTitle: 'Weighted progress',
    weightedNote: 'Default weights: every item counts 1',
    selfTitle: 'Lessons you marked complete',
    selfNote: 'Unverified, not counted as verification',
    completionNote:
      'Completion counts the lessons you marked complete and the assignments you submitted; it does not mean they are verified.',
    breakdownTitle: 'Required items in detail',
    itemColumn: 'Item',
    coreColumn: 'Core',
    fullColumn: 'Full',
    lessons: 'Lessons',
    assignments: 'Assignments',
    quizzes: 'Quizzes',
    quizNote:
      'Quiz results are not recorded yet, so no quiz counts as completed.',
    evidenceTitle: 'Evidence',
    githubUrl: 'GitHub link submissions',
    verified: 'Verified records',
    unverified: 'Unverified records',
    evidenceNote:
      'Elzero scores and GitHub links are never verified automatically.',
    stagesTitle: 'Stages and required items',
    stagesNote:
      'Per-stage status and scores are not shown until verified evidence exists.',
    accessTotals: 'Stage access (totals)',
    openStages: 'Open stages',
    completed: 'Completed',
    available: 'Available',
    locked: 'Locked',
    undetermined: 'Not determined yet',
    course: 'Course',
    type: 'Type',
    required: 'Required items (as stated by the source)',
    access: 'Access',
    accessUnknown: 'Not determined yet',
    loadFailedTitle: "Your progress couldn't load",
    loadFailedBody:
      'The server answered, but your progress could not be loaded. Try again in a moment.',
  },
  ar: {
    eyebrow: 'الشفافية في التقدم',
    title: 'تحليل التقدم وأدلة المهارات',
    description:
      'نعرض التقدم البسيط والموزون كلًّا على حدة، ونفصل ما أقررت به بنفسك عمّا تم توثيقه.',
    releaseChip: 'إصدار المحتوى:',
    noRelease: dashboardText.ar.noRelease,
    notAvailable: dashboardText.ar.notAvailable,
    signInAction: dashboardText.ar.signInAction,
    summaryTitle: 'ملخص التقدم',
    weightedTitle: 'التقدم الموزون',
    weightedNote: 'أوزان افتراضية: كل عنصر بوزن 1',
    selfTitle: 'دروس أقررت بإكمالها',
    selfNote: 'غير موثَّق ولا يُحسب كتحقق',
    completionNote:
      'يُحسب الإكمال من الدروس التي علّمتها مكتملة والتكليفات التي أرسلتها، ولا يعني ذلك أنها موثّقة.',
    breakdownTitle: 'تفاصيل العناصر المطلوبة',
    itemColumn: 'العنصر',
    coreColumn: 'الأساسي (Core)',
    fullColumn: 'الكامل (Full)',
    lessons: 'الدروس',
    assignments: 'التكليفات',
    quizzes: 'الاختبارات',
    quizNote: 'نتائج الاختبارات لا تُسجَّل بعد، لذلك لا يُحسب أي اختبار مكتملًا.',
    evidenceTitle: 'الأدلة',
    githubUrl: 'تسليمات برابط GitHub',
    verified: 'سجلات موثّقة',
    unverified: 'سجلات غير موثّقة',
    evidenceNote: 'لا نوثّق درجات Elzero أو روابط GitHub تلقائيًا.',
    stagesTitle: 'المراحل والعناصر المطلوبة',
    stagesNote: 'لا نعرض حالة أو درجة لكل مرحلة قبل توفر أدلة موثّقة.',
    accessTotals: 'حالة الوصول للمراحل (إجمالي)',
    openStages: 'مراحل مفتوحة',
    completed: 'مكتملة',
    available: 'متاحة',
    locked: 'مقفولة',
    undetermined: 'غير محددة بعد',
    course: 'الكورس',
    type: 'التصنيف',
    required: 'العناصر المطلوبة (حسب المصدر)',
    access: 'الوصول',
    accessUnknown: 'غير محدد بعد',
    loadFailedTitle: 'تعذّر تحميل تقدّمك',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل تقدّمك. حاول مرة أخرى بعد قليل.',
  },
} satisfies Record<Locale, Record<string, string>>;
