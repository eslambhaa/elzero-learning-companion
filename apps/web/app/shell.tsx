'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { content } from './content';
import type { Locale, Theme } from './preferences';
import { isActiveRoute, isPublicRoute } from './shell-routes';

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
  const publicRoute = isPublicRoute(pathname);
  const [expanded, setExpanded] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const links = [
    ['/', t.welcome],
    ['/dashboard', t.dashboard],
    ['/roadmap', t.roadmap],
  ];
  const labels =
    locale === 'ar'
      ? { menu: 'القائمة', open: 'فتح القائمة', close: 'إغلاق القائمة' }
      : { menu: 'Menu', open: 'Open menu', close: 'Close menu' };

  useEffect(() => {
    const query = window.matchMedia('(max-width: 920px)');
    const update = () => {
      setMobile(query.matches);
      setDrawerOpen(false);
    };
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    setDrawerOpen(false);
    if (canvas.current) canvas.current.scrollTop = 0;
  }, [pathname]);
  useEffect(() => {
    if (!drawerOpen) return;
    close.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
        trigger.current?.focus();
      } else if (event.key === 'Tab') {
        const items = sidebar.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled])',
        );
        if (!items?.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen]);
  function dismiss() {
    setDrawerOpen(false);
    trigger.current?.focus();
  }
  function save(name: string, value: string) {
    document.cookie = `${name}=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
    router.refresh();
  }
  const preferences = (
    <div className="preferences shell-preferences">
      {publicRoute ? (
        <div className="public-preference-buttons">
          <button
            type="button"
            aria-label={t.theme}
            onClick={() =>
              save('elzero-theme', theme === 'light' ? 'dark' : 'light')
            }
          >
            <span
              className={`design-icon design-icon-theme-${theme === 'light' ? 'dark' : 'light'}`}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            aria-label={t.language}
            onClick={() => save('elzero-locale', locale === 'ar' ? 'en' : 'ar')}
          >
            {locale === 'ar' ? 'EN' : 'عربي'}
          </button>
        </div>
      ) : (
        <>
          <label>
            {t.language}
            <select
              value={locale}
              onChange={(e) => save('elzero-locale', e.target.value)}
            >
              <option value="en">English</option>
              <option value="ar">العربية</option>
            </select>
          </label>
          <label>
            {t.theme}
            <select
              value={theme}
              onChange={(e) => save('elzero-theme', e.target.value)}
            >
              <option value="light">{t.light}</option>
              <option value="dark">{t.dark}</option>
            </select>
          </label>
        </>
      )}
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
          <>
            <Link href="/login">{t.signIn}</Link>
            {pathname === '/' && (
              <Link className="public-start" href="/onboarding">
                {locale === 'ar' ? 'ابدأ مجانًا' : 'Get started'}
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  );
  const brand = (
    <Link className="brand" href="/">
      <span className="brand-mark" aria-hidden="true">
        E
      </span>
      <span>
        Elzero <small>Learning Companion</small>
      </span>
    </Link>
  );
  const nav = (
    <nav aria-label={t.nav} className="shell-nav">
      {links.map(([href, label], index) => (
        <Link
          key={href}
          href={href}
          aria-current={isActiveRoute(pathname, href) ? 'page' : undefined}
          title={label}
          aria-label={label}
        >
          <span className="shell-icon" aria-hidden="true">
            <svg
              className="shell-icon-outline"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {index === 0 ? (
                <path d="M3 11.5 12 4l9 7.5M5.5 10v9h13v-9M10 19v-5h4v5" />
              ) : index === 1 ? (
                <>
                  <rect x="4" y="4" width="6" height="6" rx="2" />
                  <rect x="14" y="4" width="6" height="6" rx="2" />
                  <rect x="4" y="14" width="6" height="6" rx="2" />
                  <rect x="14" y="14" width="6" height="6" rx="2" />
                </>
              ) : (
                <>
                  <path d="M5 5h5l4 14h5M5 19h4" />
                  <circle cx="5" cy="5" r="2" />
                  <circle cx="19" cy="19" r="2" />
                </>
              )}
            </svg>
            <svg
              className="shell-icon-filled"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              aria-hidden="true"
              fill="currentColor"
              fillRule="evenodd"
              clipRule="evenodd"
            >
              {index === 0 ? (
                <path d="M10.6 3.8a2 2 0 0 1 2.8 0l8 7a1 1 0 0 1-1.3 1.5l-.6-.5v6.7A2.5 2.5 0 0 1 17 21H7a2.5 2.5 0 0 1-2.5-2.5v-6.7l-.6.5a1 1 0 1 1-1.3-1.5l8-7ZM10 15a2 2 0 1 1 4 0v4h-4v-4Z" />
              ) : index === 1 ? (
                <path d="M3 6a3 3 0 0 1 3-3h3a3 3 0 0 1 3 3v3a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6Zm3 1v1h3V7H6Zm7-1a3 3 0 0 1 3-3h2a3 3 0 0 1 3 3v3a3 3 0 0 1-3 3h-2a3 3 0 0 1-3-3V6Zm3 1v1h2V7h-2ZM3 16a3 3 0 0 1 3-3h3a3 3 0 0 1 3 3v2a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-2Zm3 0v2h3v-2H6Zm7 0a3 3 0 0 1 3-3h2a3 3 0 0 1 3 3v2a3 3 0 0 1-3 3h-2a3 3 0 0 1-3-3v-2Zm3 0v2h2v-2h-2Z" />
              ) : (
                <path d="M5 2a3 3 0 0 1 2.83 2H10a2 2 0 0 1 1.92 1.45l3.2 11.1a.6.6 0 0 0 .58.45h1.47a3 3 0 1 1 0 2h-1.47a2.6 2.6 0 0 1-2.5-1.88L10 6H7.83A3 3 0 1 1 5 2Zm0 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm14 13a1 1 0 1 0 0 2 1 1 0 0 0 0-2ZM4 18a1 1 0 0 1 1-1h4a1 1 0 1 1 0 2H5a1 1 0 0 1-1-1Z" />
              )}
            </svg>
          </span>
          <span className="shell-nav-label">{label}</span>
        </Link>
      ))}
    </nav>
  );

  return (
    <>
      <a className="skip" href="#main">
        {t.skip}
      </a>
      {publicRoute ? (
        <div
          className={`app-frame public-shell${pathname === '/' ? ' welcome-shell' : ''}`}
        >
          <header className="site-header">
            <div className="header-inner">
              {brand}
              {preferences}
            </div>
            {pathname === '/' && signedIn && (
              <div className="public-navigation">{nav}</div>
            )}
          </header>
          <main id="main" tabIndex={-1}>
            {children}
          </main>
          <footer>{t.footer}</footer>
        </div>
      ) : (
        <div className={`academy-shell${expanded ? ' is-expanded' : ''}`}>
          <header className="academy-topbar">
            <button
              ref={trigger}
              className="menu-trigger"
              type="button"
              aria-label={
                mobile ? (drawerOpen ? labels.close : labels.open) : labels.menu
              }
              aria-controls="app-navigation"
              aria-expanded={mobile ? drawerOpen : expanded}
              onClick={() =>
                mobile ? setDrawerOpen(!drawerOpen) : setExpanded(!expanded)
              }
            >
              <svg
                aria-hidden="true"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            {brand}
            {preferences}
          </header>
          <div className="academy-body">
            {mobile && drawerOpen && (
              <button
                className="drawer-backdrop"
                aria-label={labels.close}
                onClick={dismiss}
              />
            )}
            {(!mobile || drawerOpen) && (
              <aside
                id="app-navigation"
                ref={sidebar}
                role={mobile ? 'dialog' : undefined}
                aria-modal={mobile ? true : undefined}
                aria-label={mobile ? t.nav : undefined}
                className={`academy-sidebar${drawerOpen ? ' drawer-open' : ''}`}
              >
                {mobile && (
                  <button
                    ref={close}
                    type="button"
                    className="drawer-close"
                    onClick={dismiss}
                  >
                    {labels.close}
                  </button>
                )}
                {nav}
                <span className="sidebar-footer">{t.footer}</span>
              </aside>
            )}
            <div className="academy-canvas-frame">
              <div className="academy-canvas" ref={canvas}>
                <main id="main" tabIndex={-1}>
                  {children}
                </main>
                <footer>{t.footer}</footer>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
