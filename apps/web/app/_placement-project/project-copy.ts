import type { Locale } from '../preferences';

// Copy for a placement project (#41): the brief, the editor with one tab per
// file, the preview and the reviewer's checks.
export const projectText = {
  en: {
    editor: 'Your project',
    files: 'Project files',
    preview: 'Preview',
    previewOf: (page: string) => `Preview of ${page}`,
    previewEmpty: (page: string) => `Nothing in ${page} yet.`,
    previewNote:
      'Press a link to open another page of the project. Images, sound and other sites do not load here.',
    missing: (address: string) =>
      `The link leads to "${address}", which is not a file of this project.`,
    page: 'Page',
    width: 'Screen width',
    widths: { 1200: 'Computer', 768: 'Tablet', 375: 'Phone' },
    run: 'Run the page',
    runAgain: 'Run again with my changes',
    runNote: 'The page and its script run when you press the button.',
    problem: 'The project stopped with an error:',
    notLoaded: 'React did not load. Check your connection, then run again.',
    editorHint:
      'Tab indents. To leave the editor with the keyboard, press Esc, then Tab.',
    count: (used: string, max: string) =>
      `${used} of ${max} characters in all files`,
    tooLong: 'The project is too long to send. Shorten one of the files.',
    intro:
      'One project covers this course and the ones before it. Build it here, file by file, and look at it in the preview. A reviewer checks every step before the result.',
    code: "The learner's files",
    checks: {
      waiting: 'The checks have not run yet.',
      running: 'Checking the steps…',
      done: (met: string, total: string) =>
        `The site ticked ${met} of ${total} steps. Compare them with the preview and change any tick that is wrong. The decision is yours.`,
      failed: 'The checks could not run here. Go through the steps by hand.',
      run: 'Run the project and check it',
      runNote:
        "This runs the learner's script on this page, in a closed frame without network or access to your account. If the page stops responding, reload it and go through the steps by hand.",
      met: 'The site found it',
      missed: 'The site did not find it',
      unknown: 'Not checked by the site',
      person: 'Look at this one yourself',
    },
  },
  ar: {
    editor: 'مشروعك',
    files: 'ملفات المشروع',
    preview: 'المعاينة',
    previewOf: (page: string) => `معاينة ${page}`,
    previewEmpty: (page: string) => `لا يوجد شيء في ${page} حتى الآن.`,
    previewNote:
      'اضغط على أي رابط لفتح صفحة أخرى من المشروع. الصور والصوت والمواقع الأخرى لا تظهر هنا.',
    missing: (address: string) =>
      `الرابط يصل إلى "${address}"، وهو ليس من ملفات المشروع.`,
    page: 'الصفحة',
    width: 'عرض الشاشة',
    widths: { 1200: 'كمبيوتر', 768: 'تابلت', 375: 'موبايل' },
    run: 'شغّل الصفحة',
    runAgain: 'شغّلها مرة أخرى بعد التعديل',
    runNote: 'تعمل الصفحة والـ script الخاص بها عند الضغط على الزر.',
    problem: 'توقف المشروع بسبب error:',
    notLoaded: 'لم يتم تحميل React. تأكد من الاتصال ثم شغّل المشروع مرة أخرى.',
    editorHint:
      'يضيف Tab مسافة في أول السطر. للخروج من المحرر بلوحة المفاتيح اضغط Esc ثم Tab.',
    count: (used: string, max: string) => `${used} من ${max} حرف في كل الملفات`,
    tooLong: 'المشروع أطول من الحد المسموح للإرسال. اختصر أحد الملفات.',
    intro:
      'مشروع واحد يغطي هذا الكورس والكورسات التي قبله. اكتبه هنا ملفًا بعد ملف، وشاهده في المعاينة. يراجع مراجعٌ كل خطوة قبل النتيجة.',
    code: 'ملفات المتعلّم',
    checks: {
      waiting: 'لم يبدأ الفحص بعد.',
      running: 'يجري فحص الخطوات…',
      done: (met: string, total: string) =>
        `اختار الموقع ${met} من ${total} خطوة. قارنها بالمعاينة وغيّر أي اختيار غير صحيح. القرار لك.`,
      failed: 'لم يعمل الفحص هنا. راجع الخطوات بنفسك.',
      run: 'شغّل المشروع وافحصه',
      runNote:
        'يشغّل هذا الزر script المتعلّم في هذه الصفحة، داخل frame مغلق بلا شبكة ولا وصول إلى حسابك. إذا توقفت الصفحة فأعد تحميلها وراجع الخطوات بنفسك.',
      met: 'وجدها الموقع',
      missed: 'لم يجدها الموقع',
      unknown: 'لم يفحصها الموقع',
      person: 'راجع هذه الخطوة بنفسك',
    },
  },
} satisfies Record<Locale, unknown>;
