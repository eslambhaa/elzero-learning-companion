// Copy and pure helpers for the official assessment page (#83c). The page
// only reads the reviewed quiz fact of a roadmap stage: nothing here calls a
// result verified, passed or complete, and no external address is typed here
// (every link comes from the API).

export const assessmentText = {
  en: {
    title: "Elzero's official test",
    titlePrefix: "Elzero's official test: ",
    eyebrow: 'From Elzero Web School · external source',
    lead: "We do not copy Elzero's questions and never ask for your Elzero login. We link to the official source and say plainly how far a result can be trusted.",
    independent:
      'This platform is independent and not run by Elzero Web School.',
    back: 'Back to the stage',
    loading: 'Loading the test details…',
    signIn: "Sign in to see Elzero's official test for this stage.",
    signInAction: 'Sign in',
    notFound: 'There is no roadmap stage with this name.',
    loadError:
      'The test details could not be loaded right now. Try again later.',
    backToRoadmap: 'Back to the roadmap',
    newTab: '(opens in a new tab)',
    locked:
      'This stage is still locked on the roadmap. Opening the external source does not change that.',
    source: {
      title: 'Official test source',
      available: {
        badge: 'External — not connected',
        line: 'Take the test on Elzero Web School. The platform cannot see your result there.',
      },
      absent: {
        badge: 'No official test',
        line: 'Elzero Web School does not publish an official test for this stage.',
      },
      unknown: {
        badge: 'Not established yet',
        line: 'We have not yet confirmed whether Elzero Web School publishes an official test for this stage.',
      },
      testLink: 'Test link:',
      open: 'Open the test on Elzero Web School',
      evidence: 'Source: ',
      checkedOn: ' · Checked on ',
    },
    record: {
      title: 'Record your result',
      badge: 'Not available yet',
      line: 'Saving an external test score is not available on the platform yet, so there is no field or save button here.',
      banner:
        'When it is available, a score will be stored as self-reported. It will never be shown as verified without real evidence, and it will not unlock stages or give XP.',
    },
    alternative: {
      title: 'Completing this stage another way',
      badge: 'Not published yet',
      line: 'A rule for completing this stage instead of an official test has not been published yet. Nothing on this page marks the stage as complete.',
      link: "See this stage's lessons and assignments",
    },
  },
  ar: {
    title: 'اختبار الزيرو الرسمي',
    titlePrefix: 'اختبار الزيرو الرسمي: ',
    eyebrow: 'من أكاديمية الزيرو · مصدر خارجي',
    lead: 'لا ننسخ أسئلة الزيرو ولا نطلب بيانات دخولك إلى موقعه. نربطك بالمصدر الرسمي ونوضح بصدق حدود الثقة في أي نتيجة.',
    independent: 'هذه المنصة مستقلة وغير تابعة لأكاديمية الزيرو.',
    back: 'العودة إلى المرحلة',
    loading: 'جارٍ تحميل تفاصيل الاختبار…',
    signIn: 'سجّل الدخول لعرض اختبار الزيرو الرسمي لهذه المرحلة.',
    signInAction: 'تسجيل الدخول',
    notFound: 'لا توجد مرحلة بهذا الاسم في خارطة الطريق.',
    loadError: 'تعذّر تحميل بيانات الاختبار الآن. حاول مرة أخرى لاحقًا.',
    backToRoadmap: 'العودة إلى خارطة الطريق',
    newTab: '(يفتح في تبويب جديد)',
    locked:
      'هذه المرحلة ما زالت مقفولة في خارطة الطريق. فتح المصدر الخارجي لا يغيّر ذلك.',
    source: {
      title: 'المصدر الرسمي للاختبار',
      available: {
        badge: 'خارجي — غير مرتبط بالمنصة',
        line: 'أدِّ الاختبار على موقع أكاديمية الزيرو. لا تصل المنصة إلى نتيجتك هناك.',
      },
      absent: {
        badge: 'لا يوجد اختبار رسمي',
        line: 'لا تنشر أكاديمية الزيرو اختبارًا رسميًا لهذه المرحلة.',
      },
      unknown: {
        badge: 'لم يُحدَّد بعد',
        line: 'لم نتأكد بعد إن كانت أكاديمية الزيرو تنشر اختبارًا رسميًا لهذه المرحلة.',
      },
      testLink: 'رابط الاختبار:',
      open: 'افتح الاختبار على موقع الزيرو',
      evidence: 'المصدر: ',
      checkedOn: ' · تاريخ التحقق: ',
    },
    record: {
      title: 'توثيق نتيجتك',
      badge: 'غير متاح بعد',
      line: 'حفظ درجة الاختبار الخارجي غير متاح في المنصة بعد، لذلك لا يوجد هنا حقل ولا زر حفظ.',
      banner:
        'عند إتاحته ستُحفظ الدرجة كإقرار ذاتي، ولن تُعرض كنتيجة موثّقة دون دليل حقيقي، ولن تفتح مراحل ولن تمنح نقاطًا.',
    },
    alternative: {
      title: 'إكمال المرحلة بطريقة بديلة',
      badge: 'لم تُنشر بعد',
      line: 'لم تُنشر بعد قاعدة لإكمال هذه المرحلة بديلًا عن الاختبار الرسمي. لا شيء في هذه الصفحة يعلّم المرحلة كمكتملة.',
      link: 'عرض دروس المرحلة وتكليفاتها',
    },
  },
} as const;

/** The address shown under "Test link:": the URL without its leading
 *  `https://` (only the leading one). */
export function displayAddress(url: string): string {
  return url.replace(/^https:\/\//, '');
}

/** The page path of a stage's assessment, with the key encoded. */
export function assessmentPath(stageKey: string): string {
  return `/assessments/${encodeURIComponent(stageKey)}`;
}
