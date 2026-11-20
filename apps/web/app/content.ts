import type { Locale } from './preferences';
export const content = {
  en: {
    skip: 'Skip to main content',
    nav: 'Main navigation',
    language: 'Language',
    theme: 'Appearance',
    light: 'Light',
    dark: 'Dark',
    welcome: 'Welcome',
    dashboard: 'Dashboard',
    roadmap: 'Roadmap',
    welcomeDescription: 'A companion for your front-end learning journey.',
    dashboardDescription:
      'Your dashboard will be available in a future update.',
    roadmapDescription:
      'The learning roadmap will be available in a future update.',
    welcomeLabel: 'Learning companion',
    dashboardLabel: 'Coming later',
    roadmapLabel: 'Coming later',
    footer:
      'An independent learning companion, not affiliated with Elzero Web School.',
    login: 'Sign in',
    loginLabel: 'Your account',
    loginDescription:
      'Sign in with your Google or GitHub account. You can keep browsing without an account.',
    continueGoogle: 'Continue with Google',
    continueGithub: 'Continue with GitHub',
    loginCancelled:
      'Sign-in was cancelled. You can try again when you are ready.',
    loginFailed: 'We could not sign you in. Please try again.',
    loginUnavailable:
      'Sign-in is not available right now. Please try again later.',
    signIn: 'Sign in',
    signedIn: 'Signed in',
    signOut: 'Sign out',
  },
  ar: {
    skip: 'انتقل إلى المحتوى الرئيسي',
    nav: 'التنقل الرئيسي',
    language: 'اللغة',
    theme: 'المظهر',
    light: 'فاتح',
    dark: 'داكن',
    welcome: 'مرحبًا',
    dashboard: 'لوحة المتابعة',
    roadmap: 'خارطة التعلم',
    welcomeDescription: 'رفيق يساعدك في رحلة تعلم تطوير واجهات الويب.',
    dashboardDescription: 'ستتوفر لوحة المتابعة في تحديث لاحق.',
    roadmapDescription: 'ستتوفر خارطة التعلم في تحديث لاحق.',
    welcomeLabel: 'رفيق التعلم',
    dashboardLabel: 'قريبًا',
    roadmapLabel: 'قريبًا',
    footer: 'رفيق تعلم مستقل، غير تابع لأكاديمية الزيرو.',
    login: 'تسجيل الدخول',
    loginLabel: 'حسابك',
    loginDescription:
      'سجّل الدخول باستخدام حساب Google أو GitHub. يمكنك متابعة التصفح دون حساب.',
    continueGoogle: 'المتابعة باستخدام Google',
    continueGithub: 'المتابعة باستخدام GitHub',
    loginCancelled: 'تم إلغاء تسجيل الدخول. يمكنك المحاولة مرة أخرى متى شئت.',
    loginFailed: 'تعذّر تسجيل دخولك. يُرجى المحاولة مرة أخرى.',
    loginUnavailable: 'تسجيل الدخول غير متاح حاليًا. يُرجى المحاولة لاحقًا.',
    signIn: 'تسجيل الدخول',
    signedIn: 'تم تسجيل الدخول',
    signOut: 'تسجيل الخروج',
  },
} satisfies Record<Locale, Record<string, string>>;
export type PageKey = 'welcome' | 'dashboard' | 'roadmap' | 'login';
