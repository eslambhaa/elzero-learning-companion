import type { Locale } from '../preferences';

// The community page's "couldn't load" line for the shared waking panel
// (183d). The panel's other strings are the shared ones (../waking-copy.ts).
// Kept apart from community-text.ts, whose existing keys are pinned.
export const communityWakingText = {
  en: {
    loadFailedTitle: "The community couldn't load",
    loadFailedBody:
      'The server answered, but the community could not be loaded. Try again in a moment.',
  },
  ar: {
    loadFailedTitle: 'تعذّر تحميل المجتمع',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل المجتمع. حاول مرة أخرى بعد قليل.',
  },
} satisfies Record<Locale, { loadFailedTitle: string; loadFailedBody: string }>;
