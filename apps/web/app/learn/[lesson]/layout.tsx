import type { ReactNode } from 'react';
import { getPreferences } from '../../server-preferences';

// The lesson page's title (WCAG 2.4.2), in the learner's language. It lives
// in the segment's layout so the page keeps its one set of reads.
const title = { en: 'Lesson', ar: 'الدرس' } as const;

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: `${title[locale]} | Elzero Learning Companion` };
}

export default function LessonLayout({ children }: { children: ReactNode }) {
  return children;
}
