import type { Locale } from '../preferences';

// The admin pages' "couldn't load" line for the shared waking panel (183d).
// The panel's other strings are the shared ones (../waking-copy.ts). Kept
// apart from the admin copy files, whose existing keys are pinned.
export const adminWakingText = {
  en: {
    loadFailedTitle: "This admin page couldn't load",
    loadFailedBody:
      'The server answered, but this admin page could not be loaded. Try again in a moment.',
  },
  ar: {
    loadFailedTitle: 'تعذّر تحميل صفحة الإدارة',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل صفحة الإدارة هذه. حاول مرة أخرى بعد قليل.',
  },
} satisfies Record<Locale, { loadFailedTitle: string; loadFailedBody: string }>;
