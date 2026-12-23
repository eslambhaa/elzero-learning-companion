import type { Locale } from '../preferences';

// The certificate page's "couldn't load" line for the shared waking panel
// (183c). The panel's other strings are the shared ones (../waking-copy.ts).
// Kept apart from certificate-text.ts, whose existing keys are counted.
export const certificateWakingText = {
  en: {
    loadFailedTitle: "Your certificate couldn't load",
    loadFailedBody:
      'The server answered, but your certificate could not be loaded. Try again in a moment.',
  },
  ar: {
    loadFailedTitle: 'تعذّر تحميل شهادتك',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل شهادتك. حاول مرة أخرى بعد قليل.',
  },
} satisfies Record<Locale, { loadFailedTitle: string; loadFailedBody: string }>;
