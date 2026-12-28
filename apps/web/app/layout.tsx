import type { ReactNode } from 'react';
import { getPreferences } from './server-preferences';
import { Shell } from './shell';
import { getSignedIn } from './supabase-server';
import './styles.css';
import './shell-layout.css';

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { locale, theme, motion } = await getPreferences();
  const signedIn = await getSignedIn();
  return (
    <html
      lang={locale}
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
      data-theme={theme}
      data-reduced-motion={motion === 'reduce' ? 'true' : undefined}
    >
      <body>
        <Shell
          locale={locale}
          theme={theme}
          motion={motion}
          signedIn={signedIn}
        >
          {children}
        </Shell>
      </body>
    </html>
  );
}
