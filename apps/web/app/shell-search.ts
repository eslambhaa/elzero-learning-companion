import { extraCourseNames, mainCourseNames } from './public-courses';
import type { Locale } from './preferences';

export type SearchItem = {
  id: string;
  group: 'courses' | 'pages';
  label: string;
  hint: string;
  href: string;
  course?: string;
  keywords: string[];
};

export function searchItems(locale: Locale): SearchItem[] {
  const ar = locale === 'ar';
  const courses = [
    ...mainCourseNames.map((name) => ({ name, main: true })),
    ...extraCourseNames.map((name) => ({ name, main: false })),
  ].map(({ name, main }): SearchItem => ({
    id: `course-${name}`,
    group: 'courses',
    label: name,
    hint: main
      ? ar
        ? 'كورس أساسي'
        : 'Main course'
      : ar
        ? 'كورس إضافي'
        : 'Extra course',
    href: '/roadmap',
    course: name,
    keywords: [name, main ? 'main' : 'extra'],
  }));
  const pages: SearchItem[] = [
    {
      id: 'page-dashboard',
      group: 'pages',
      label: ar ? 'لوحة المتابعة' : 'Dashboard',
      hint: '/dashboard',
      href: '/dashboard',
      keywords: ['dashboard', 'لوحة المتابعة', 'home'],
    },
    {
      id: 'page-roadmap',
      group: 'pages',
      label: ar ? 'خارطة التعلم' : 'Roadmap',
      hint: '/roadmap',
      href: '/roadmap',
      keywords: ['roadmap', 'خارطة التعلم', 'stages', 'courses'],
    },
    {
      id: 'page-planner',
      group: 'pages',
      label: ar ? 'المخطط' : 'Planner',
      hint: '/planner',
      href: '/planner',
      keywords: ['planner', 'المخطط', 'focus', 'timer', 'مؤقت', 'التركيز'],
    },
    {
      id: 'page-community',
      group: 'pages',
      label: ar ? 'المجتمع' : 'Community',
      hint: '/community',
      href: '/community',
      keywords: ['community', 'المجتمع', 'leaderboard', 'لوحة الصدارة'],
    },
    {
      id: 'page-setup',
      group: 'pages',
      label: ar ? 'إعداد التعلم' : 'Learning setup',
      hint: '/onboarding',
      href: '/onboarding',
      keywords: ['onboarding', 'setup', 'goal', 'إعداد', 'الهدف'],
    },
  ];
  return [...courses, ...pages];
}

export function filterSearch(items: SearchItem[], query: string): SearchItem[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return items;
  return items.filter((item) =>
    [item.label, ...item.keywords].some((text) =>
      text.toLocaleLowerCase().includes(q),
    ),
  );
}
