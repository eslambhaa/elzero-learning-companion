import type { ReactNode } from 'react';
import { getPreferences } from './server-preferences';
import { Shell } from './shell';
import './styles.css';

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { locale, theme } = await getPreferences();
  return (
    <html
      lang={locale}
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
      data-theme={theme}
    >
      <body>
        <Shell locale={locale} theme={theme}>
          {children}
        </Shell>
      </body>
    </html>
  );
}
