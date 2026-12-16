import {
  CERTIFICATE_UNOFFICIAL_AR,
  CERTIFICATE_UNOFFICIAL_EN,
} from '@elzero/shared';

// Shared by the server pages and the client views, so it is not a client
// module. The certificate is issued by Elzero Learning Companion, never by
// Elzero Web School; every surface shows the unofficial sentence.
// "{date}" is replaced with the formatted date, and "{url}" (#127) with the
// verify address through templateParts, so the address can sit in its own
// <bdi> element.
export const certificateText = {
  en: {
    signIn: 'Sign in to see your certificate.',
    signInLink: 'Sign in',
    error: 'Your certificate could not be loaded. Try again in a minute.',
    loading: 'Loading your certificate…',
    unofficial: CERTIFICATE_UNOFFICIAL_EN,
    deletion:
      'Deleting your account deletes your certificate; its verification code will stop working.',
    lockedTitle: 'Certificate requires 100% of the Full Track',
    lockedPercent: 'Your Full Track progress',
    notAvailable: 'not available',
    coreOnly: 'Finishing the Core Track alone does not issue a certificate.',
    quizzesLater:
      'Quizzes count toward the Full Track and open in a later update.',
    progressLink: 'See your progress',
    eligibleTitle: 'You completed the Full Track',
    eligibleBody:
      'Type the name to print on your certificate. You can issue it once.',
    nameLabel: 'Name to print',
    nameHint: "Letters, spaces, . ' - only. 2–80 characters.",
    nameFinal:
      'This name is printed exactly as you write it and cannot be changed later.',
    nameInvalid:
      "Enter a name of 2 to 80 characters with at least 2 letters, using only letters, spaces and . ' -",
    issue: 'Issue certificate',
    confirmTitle: 'Issue your certificate?',
    confirmName: 'The name that will be printed',
    confirm: 'Confirm and issue',
    back: 'Back',
    close: 'Close',
    issuedTitle: 'Your certificate',
    status: 'Status',
    valid: 'Valid',
    revoked: 'Revoked',
    revokedOn: 'This certificate was revoked on {date}.',
    name: 'Name',
    issuedOn: 'Issue date',
    codeLabel: 'Verification code',
    copy: 'Copy',
    copyLabel: 'Copy verification code',
    copied: 'Verification code copied.',
    copyFailed: 'Copying failed. Select the code and copy it yourself.',
    openVerify: 'Open public verification page',
    publicShows:
      'The public verification page shows only the status, this name and the issue date.',
    publicAlways:
      'Anyone with the verification code can check this certificate. Turning the public check off is not available.',
    fromProgress: 'Your Full Track certificate',
    documentTitle: 'Full Track Completion Certificate',
    documentPresented: 'This certificate is presented to',
    documentReason:
      'for completing every required lesson, assignment and quiz of the Front-End Full Track (Core and Extra) on Elzero Learning Companion.',
    documentVerifyAt: 'Check this certificate at {url}',
    downloadTitle: 'Download',
    download: 'Download PDF',
    downloadHint:
      'Opens your browser\'s print window. Choose "Save as PDF" as the destination.',
    downloadUnsupported:
      'This browser cannot open the print window. Use its menu to print the page or save it as PDF.',
    downloadRevoked: 'A revoked certificate cannot be downloaded.',
    errors: {
      not_eligible:
        'The certificate is available only at 100% of the Full Track.',
      invalid_request: 'This name cannot be printed. Check it and try again.',
      rate_limited: 'Too many attempts. Wait a minute and try again.',
      unavailable: 'Certificates are not available right now.',
      error: 'Something went wrong. Try again.',
    },
    // The optional public share link (#128, 36c).
    shareTitle: 'Public link',
    shareLabel: 'Share a public link',
    shareDescription:
      'Off by default. Anyone with the link sees the status, your printed name and the issue date. Your verification code works whether the link is on or off.',
    shareLinkLabel: 'Your public link',
    copyLink: 'Copy link',
    copyLinkLabel: 'Copy public link',
    linkCopied: 'Link copied.',
    openLink: 'Open the public page',
    shareOnHint:
      'Turning the link off stops it at once. Turning it on again makes a new link.',
    sharedOn: 'Link made on {date}.',
    shareNowOn: 'Public link is on.',
    shareNowOff: 'Public link is off.',
    shareRevoked: 'A revoked certificate cannot be shared.',
    offConfirmTitle: 'Turn off the public link?',
    offConfirmBody:
      'The current link stops working at once and cannot be restored. If you turn sharing on again, you get a new link.',
    offConfirm: 'Turn off',
    shareErrors: {
      certificate_revoked: 'A revoked certificate cannot be shared.',
      certificate_not_issued: 'Issue your certificate first.',
      certificate_share_stale:
        'This page is out of date: another account is signed in now. Nothing was changed. The page is refreshing.',
      certificate_share_changed:
        'Your public link changed in another tab or device. Nothing was changed. The page is refreshing to show the current link.',
      rate_limited: 'Too many changes. Wait a minute and try again.',
      unavailable: 'Sharing is not available right now.',
      // Round 6: the answer was lost (network error, timeout, server error).
      unknown:
        'The change may or may not have gone through. The page is refreshing to show the current state.',
      // #176: a lost answer the fresh page does not confirm yet.
      unknown_unconfirmed:
        'The change could not be confirmed yet. It may still take effect. Reload the page in a moment to see the current state.',
      error: 'Something went wrong. Try again.',
    },
    // The public page of a shared link (/certificates/share/[code]).
    share: {
      metaTitle: 'Shared certificate',
      notFound:
        'This link does not work. It may have been turned off, or it may be wrong.',
      sharedBy:
        'Shared by the certificate holder, who can turn this link off at any time.',
    },
    verify: {
      title: 'Check a certificate',
      codeLabel: 'Verification code',
      codeHint:
        'The code has 32 letters and digits. Dashes and spaces are ignored.',
      check: 'Check',
      invalid: 'This is not a valid verification code.',
      resultTitle: 'Result',
      status: 'Status',
      valid: 'Valid',
      revoked: 'Revoked',
      name: 'Name',
      issuedOn: 'Issue date',
      issuedBy:
        'Issued by Elzero Learning Companion for completing the Front-End Full Track.',
      revokedOn: 'This certificate was revoked on {date}.',
      notFound:
        'No certificate matches this code. Check the code and try again.',
      rateLimited: 'Too many checks. Try again in a minute.',
      unavailable: 'Verification is not available right now.',
      retryHint: 'The service may be starting up. Try again in a minute.',
      retry: 'Try again',
      loading: 'Checking the certificate…',
      privacy:
        'This page shows only the status, name and issue date. It never shows email, grades or other account details.',
      another: 'Check another code',
      metaTitle: 'Certificate check',
    },
  },
  ar: {
    signIn: 'سجّل الدخول لترى شهادتك.',
    signInLink: 'تسجيل الدخول',
    error: 'تعذّر تحميل شهادتك. حاول مرة أخرى بعد دقيقة.',
    loading: 'جارٍ تحميل شهادتك…',
    unofficial: CERTIFICATE_UNOFFICIAL_AR,
    deletion: 'حذف حسابك يحذف شهادتك، ويتوقف رقم التحقق الخاص بها عن العمل.',
    lockedTitle: 'تتطلب الشهادة إتمام المسار الكامل بنسبة ١٠٠٪',
    lockedPercent: 'تقدمك في المسار الكامل',
    notAvailable: 'غير متاح',
    coreOnly: 'إنهاء المسار الأساسي وحده لا يمنحك شهادة.',
    quizzesLater: 'الاختبارات تُحسب ضمن المسار الكامل، وستُتاح في تحديث قادم.',
    progressLink: 'اعرض تقدمك',
    eligibleTitle: 'أتممت المسار الكامل',
    eligibleBody: 'اكتب الاسم الذي سيُطبع على شهادتك. يمكنك إصدارها مرة واحدة.',
    nameLabel: 'الاسم المطبوع',
    nameHint:
      "حروف ومسافات فقط، ويمكن استخدام النقطة والفاصلة العليا (') والشرطة (-). من ٢ إلى ٨٠ حرفًا.",
    nameFinal: 'يُطبع هذا الاسم كما تكتبه تمامًا، ولا يمكن تغييره لاحقًا.',
    nameInvalid:
      "اكتب اسمًا من ٢ إلى ٨٠ حرفًا فيه حرفان على الأقل، باستخدام الحروف والمسافات والنقطة والفاصلة العليا (') والشرطة (-) فقط.",
    issue: 'إصدار الشهادة',
    confirmTitle: 'هل تريد إصدار شهادتك؟',
    confirmName: 'الاسم الذي سيُطبع',
    confirm: 'تأكيد وإصدار',
    back: 'رجوع',
    close: 'إغلاق',
    issuedTitle: 'شهادتك',
    status: 'الحالة',
    valid: 'صالحة',
    revoked: 'ملغاة',
    revokedOn: 'أُلغيت هذه الشهادة في {date}.',
    name: 'الاسم',
    issuedOn: 'تاريخ الإصدار',
    codeLabel: 'رقم التحقق',
    copy: 'نسخ',
    copyLabel: 'نسخ رقم التحقق',
    copied: 'تم نسخ رقم التحقق.',
    copyFailed: 'تعذّر النسخ. حدّد الرقم وانسخه بنفسك.',
    openVerify: 'افتح صفحة التحقق العامة',
    publicShows:
      'تعرض صفحة التحقق العامة الحالة وهذا الاسم وتاريخ الإصدار فقط.',
    publicAlways:
      'يمكن لأي شخص لديه رقم التحقق أن يتحقق من هذه الشهادة. إيقاف التحقق العام غير متاح.',
    fromProgress: 'شهادة المسار الكامل',
    documentTitle: 'شهادة إتمام المسار الكامل',
    documentPresented: 'تُمنح هذه الشهادة إلى',
    documentReason:
      'لإتمام جميع الدروس والتكليفات والاختبارات المطلوبة في المسار الكامل لتطوير الواجهات الأمامية (الأساسي والإضافي) على Elzero Learning Companion.',
    documentVerifyAt: 'تحقق من هذه الشهادة على {url}',
    downloadTitle: 'التنزيل',
    download: 'تنزيل الشهادة PDF',
    downloadHint:
      'يفتح نافذة الطباعة في متصفحك. اختر «حفظ بتنسيق PDF» (Save as PDF) وجهةً للطباعة.',
    downloadUnsupported:
      'لا يستطيع هذا المتصفح فتح نافذة الطباعة. استخدم قائمة المتصفح لطباعة الصفحة أو حفظها بتنسيق PDF.',
    downloadRevoked: 'لا يمكن تنزيل شهادة ملغاة.',
    errors: {
      not_eligible: 'الشهادة متاحة فقط عند إتمام المسار الكامل بنسبة ١٠٠٪.',
      invalid_request: 'لا يمكن طباعة هذا الاسم. راجعه وحاول مرة أخرى.',
      rate_limited: 'محاولات كثيرة. انتظر دقيقة ثم حاول مرة أخرى.',
      unavailable: 'الشهادات غير متاحة حاليًا.',
      error: 'حدث خطأ. حاول مرة أخرى.',
    },
    // The optional public share link (#128, 36c).
    shareTitle: 'الرابط العام',
    shareLabel: 'مشاركة رابط عام',
    shareDescription:
      'مُغلق افتراضيًا. يرى كل من لديه الرابط الحالة واسمك المطبوع وتاريخ الإصدار. يعمل رقم التحقق سواء كان الرابط مفعّلًا أم لا.',
    shareLinkLabel: 'رابطك العام',
    copyLink: 'نسخ الرابط',
    copyLinkLabel: 'نسخ الرابط العام',
    linkCopied: 'تم نسخ الرابط.',
    openLink: 'افتح الصفحة العامة',
    shareOnHint: 'إيقاف الرابط يوقفه فورًا، وتفعيله من جديد يُنشئ رابطًا جديدًا.',
    sharedOn: 'أُنشئ الرابط في {date}.',
    shareNowOn: 'الرابط العام مفعّل.',
    shareNowOff: 'الرابط العام متوقف.',
    shareRevoked: 'لا يمكن مشاركة شهادة ملغاة.',
    offConfirmTitle: 'هل تريد إيقاف الرابط العام؟',
    offConfirmBody:
      'سيتوقف الرابط الحالي فورًا ولا يمكن استعادته. إذا فعّلت المشاركة من جديد ستحصل على رابط جديد.',
    offConfirm: 'إيقاف',
    shareErrors: {
      certificate_revoked: 'لا يمكن مشاركة شهادة ملغاة.',
      certificate_not_issued: 'أصدِر شهادتك أولًا.',
      certificate_share_stale:
        'هذه الصفحة لم تعد محدّثة، فقد سُجّل الدخول بحساب آخر. لم يتغيّر شيء، ويجري تحديث الصفحة الآن.',
      certificate_share_changed:
        'تغيّر رابطك العام من تبويب أو جهاز آخر. لم يتغيّر شيء، ويجري تحديث الصفحة لعرض الرابط الحالي.',
      rate_limited: 'تغييرات كثيرة. انتظر دقيقة ثم حاول مرة أخرى.',
      unavailable: 'المشاركة غير متاحة حاليًا.',
      unknown:
        'قد يكون التغيير تمّ وقد لا يكون. يجري تحديث الصفحة لعرض الحالة الحالية.',
      unknown_unconfirmed:
        'تعذّر تأكيد التغيير حتى الآن، وقد يسري لاحقًا. أعد تحميل الصفحة بعد لحظات لعرض الحالة الحالية.',
      error: 'حدث خطأ. حاول مرة أخرى.',
    },
    // The public page of a shared link (/certificates/share/[code]).
    share: {
      metaTitle: 'شهادة مُشارَكة',
      notFound: 'هذا الرابط لا يعمل. ربما أُوقف أو أنه غير صحيح.',
      sharedBy: 'شاركها صاحب الشهادة، ويمكنه إيقاف هذا الرابط في أي وقت.',
    },
    verify: {
      title: 'تحقق من شهادة',
      codeLabel: 'رقم التحقق',
      codeHint: 'يتكون الرقم من ٣٢ حرفًا ورقمًا. تُتجاهل الشرطات والمسافات.',
      check: 'تحقق',
      invalid: 'هذا ليس رقم تحقق صحيحًا.',
      resultTitle: 'النتيجة',
      status: 'الحالة',
      valid: 'صالحة',
      revoked: 'ملغاة',
      name: 'الاسم',
      issuedOn: 'تاريخ الإصدار',
      issuedBy:
        'أصدرها Elzero Learning Companion، رفيق التعلم المستقل، لإتمام المسار الكامل لتطوير الواجهات الأمامية.',
      revokedOn: 'أُلغيت هذه الشهادة في {date}.',
      notFound: 'لا توجد شهادة بهذا الرقم. راجع الرقم وحاول مرة أخرى.',
      rateLimited: 'عمليات تحقق كثيرة. حاول مرة أخرى بعد دقيقة.',
      unavailable: 'التحقق غير متاح حاليًا.',
      retryHint: 'قد تكون الخدمة في طور التشغيل. حاول مرة أخرى بعد دقيقة.',
      retry: 'حاول مرة أخرى',
      loading: 'جارٍ التحقق من الشهادة…',
      privacy:
        'تعرض هذه الصفحة الحالة والاسم وتاريخ الإصدار فقط، ولا تعرض أبدًا البريد الإلكتروني أو الدرجات أو أي بيانات أخرى للحساب.',
      another: 'تحقق من رقم آخر',
      metaTitle: 'التحقق من الشهادة',
    },
  },
} as const;

export type CertificateText = (typeof certificateText)['en'];
export type CertificateErrorKey = keyof CertificateText['errors'];
export type CertificateShareErrorKey = keyof CertificateText['shareErrors'];

export const withDate = (template: string, date: string) =>
  template.replace('{date}', date);

// The text before and after `placeholder`, for a template whose value is
// rendered as its own element. A template without it keeps all its text.
export const templateParts = (
  template: string,
  placeholder: string,
): [string, string] => {
  const at = template.indexOf(placeholder);
  return at < 0
    ? [template, '']
    : [template.slice(0, at), template.slice(at + placeholder.length)];
};
