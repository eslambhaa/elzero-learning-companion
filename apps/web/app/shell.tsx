'use client';

import { Button } from '@elzero/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';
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
  const [navOpen, setNavOpen] = useState(false);
  const navToggle = useRef<HTMLButtonElement>(null);
  function closeNav() {
    setNavOpen(false);
    navToggle.current?.focus();
  }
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
      <div
        className={`app-frame${signedIn ? ' has-sidebar' : ''}${navOpen ? ' nav-open' : ''}`}
      >
        {signedIn && (
          <aside
            className="sidebar"
            id="app-navigation"
            onKeyDown={(event) => {
              if (event.key === 'Escape') closeNav();
            }}
          >
            <Link
              className="sidebar-brand"
              href="/"
              aria-label="Elzero Learning Companion"
            >
              <span className="brand-mark" aria-hidden="true">
                E
              </span>
              <span className="sidebar-label">Elzero Learning Companion</span>
            </Link>
            {navOpen && (
              <Button
                className="sidebar-close"
                aria-label={
                  locale === 'ar' ? 'إغلاق قائمة التنقل' : 'Close navigation'
                }
                onClick={closeNav}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                >
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </Button>
            )}
            <nav aria-label={t.nav}>
              {links.map(([href, label], index) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={pathname === href ? 'page' : undefined}
                  title={label}
                  aria-label={label}
                  onClick={() => setNavOpen(false)}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    {index === 0 ? (
                      <path d="M3 10.5 12 3l9 7.5V20H3z" />
                    ) : index === 1 ? (
                      <>
                        <rect x="3" y="3" width="7" height="7" rx="2" />
                        <rect x="14" y="3" width="7" height="7" rx="2" />
                        <rect x="3" y="14" width="7" height="7" rx="2" />
                        <rect x="14" y="14" width="7" height="7" rx="2" />
                      </>
                    ) : (
                      <>
                        <path d="M3 5.5 9 3l6 2.5L21 3v15.5L15 21l-6-2.5L3 21z" />
                        <path d="M9 3v15.5M15 5.5V21" />
                      </>
                    )}
                  </svg>
                  <span className="sidebar-label">{label}</span>
                </Link>
              ))}
            </nav>
          </aside>
        )}
        <div className="app-body">
          <header className="site-header">
            <div className="header-inner">
              {signedIn && (
                <Button
                  className="nav-toggle"
                  ref={navToggle}
                  type="button"
                  aria-controls="app-navigation"
                  aria-expanded={navOpen}
                  aria-label={
                    locale === 'ar' ? 'تبديل قائمة التنقل' : 'Toggle navigation'
                  }
                  onClick={() => setNavOpen(!navOpen)}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  >
                    <path d="M4 7h16M4 12h16M4 17h16" />
                  </svg>
                </Button>
              )}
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
                    onChange={(event) =>
                      save('elzero-theme', event.target.value)
                    }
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
            {!signedIn && (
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
            )}
          </header>
          <main id="main" tabIndex={-1}>
            {children}
          </main>
          <footer>{t.footer}</footer>
        </div>
      </div>
    </>
  );
}
