import type { ReactNode } from 'react';
import { getPreferences } from '../../server-preferences';
import { assignmentText } from './assignment-copy';
// The on-platform task layout (0044), kept apart from the guarded shared
// stylesheet: the same variables and logical properties only.
import './assignment-platform.css';

// The assignment page's title (WCAG 2.4.2), in the learner's language. It
// lives in the segment's layout so the page keeps its one set of reads.
export async function generateMetadata() {
  const { locale } = await getPreferences();
  return {
    title: `${assignmentText[locale].title} | Elzero Learning Companion`,
  };
}

export default function AssignmentLayout({
  children,
}: {
  children: ReactNode;
}) {
  return children;
}
