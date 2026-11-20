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
  },
} satisfies Record<Locale, Record<string, string>>;
export type PageKey = 'welcome' | 'dashboard' | 'roadmap';
