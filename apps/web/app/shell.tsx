'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { content } from './content';
import type { Locale, Theme } from './preferences';

export function Shell({
  locale,
  theme,
  signedIn,
  children,
}: {
  locale: Locale;
  theme: Theme;
  signedIn: boolean;
  children: ReactNode;
}) {
  const t = content[locale];
  const pathname = usePathname();
  const router = useRouter();
  const links = [
    ['/', t.welcome],
    ['/dashboard', t.dashboard],
    ['/roadmap', t.roadmap],
  ];
  function save(name: string, value: string) {
    document.cookie = `${name}=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
    router.refresh();
  }
  return (
    <>
      <a className="skip" href="#main">
        {t.skip}
      </a>
      <div className="app-frame">
        <header className="site-header">
          <div className="header-inner">
            <Link className="brand" href="/">
              <span className="brand-mark" aria-hidden="true">
                E
              </span>
              <span>
                Elzero <small>Learning Companion</small>
              </span>
            </Link>
            <div className="preferences">
              <label>
                {t.language}
                <select
                  value={locale}
                  onChange={(event) =>
                    save('elzero-locale', event.target.value)
                  }
                >
                  <option value="en">English</option>
                  <option value="ar">العربية</option>
                </select>
              </label>
              <label>
                {t.theme}
                <select
                  value={theme}
                  onChange={(event) => save('elzero-theme', event.target.value)}
                >
                  <option value="light">{t.light}</option>
                  <option value="dark">{t.dark}</option>
                </select>
              </label>
              <div className="account">
                {signedIn ? (
                  <>
                    <span>{t.signedIn}</span>
                    <Link href="/onboarding">{t.learningSetup}</Link>
                    <form method="post" action="/auth/sign-out">
                      <button type="submit">{t.signOut}</button>
                    </form>
                  </>
                ) : (
                  <Link href="/login">{t.signIn}</Link>
                )}
              </div>
            </div>
          </div>
          <nav className="navigation" aria-label={t.nav}>
            <div className="nav-inner">
              {links.map(([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={pathname === href ? 'page' : undefined}
                >
                  {label}
                </Link>
              ))}
            </div>
          </nav>
        </header>
        <main id="main" tabIndex={-1}>
          {children}
        </main>
        <footer>{t.footer}</footer>
      </div>
    </>
  );
}
