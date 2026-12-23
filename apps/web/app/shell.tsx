'use client';

import {
  AppIcon,
  Button,
  IconButton,
  Mascot,
  ModalDialog,
  type AppIconName,
} from '@elzero/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { content } from './content';
import { CourseIcon } from './course-icon';
import { mascotChangeEvent, mascotStorageKey } from './milestones';
import type { Locale, Motion, Theme } from './preferences';
import { isActiveRoute, isPublicRoute } from './shell-routes';
import { filterSearch, searchItems } from './shell-search';

type NavItem = { icon: AppIconName; href?: string };

/** Routes without `href` are not built yet and render as unavailable. */
const navGroups: NavItem[][] = [
  [
    { icon: 'dashboard', href: '/dashboard' },
    { icon: 'roadmap', href: '/roadmap' },
    { icon: 'planner', href: '/planner' },
  ],
  [
    { icon: 'progress', href: '/progress' },
    { icon: 'achievements', href: '/achievements' },
    { icon: 'community', href: '/community' },
  ],
];

const shellCopy = {
  en: {
    dashboard: 'Dashboard',
    roadmap: 'Roadmap',
    planner: 'Planner',
    progress: 'Progress',
    achievements: 'Achievements',
    community: 'Community',
    profile: 'Profile',
    settings: 'Settings',
    soon: 'Soon',
    soonHint: 'Coming in a later update',
    menu: 'Collapse or expand navigation',
    open: 'Open menu',
    close: 'Close menu',
    search: 'Search courses and pages',
    searchTitle: 'Quick search',
    courses: 'Roadmap courses',
    pages: 'Quick jump',
    noResults: 'No matching results',
    noResultsHint: 'Try HTML, React or Roadmap.',
    language: 'التبديل إلى العربية',
    toLight: 'Switch to light theme',
    toDark: 'Switch to dark theme',
    motion: 'Reduce motion',
    mascot: 'Study buddy',
    mascotTip:
      'Small steps add up. Open the roadmap and pick up where you left off.',
    hideMascot: 'Hide study buddy',
    showMascot: 'Show study buddy',
    account: 'Account',
  },
  ar: {
    dashboard: 'لوحة المتابعة',
    roadmap: 'خارطة التعلم',
    planner: 'المخطط',
    progress: 'التقدم',
    achievements: 'الإنجازات',
    community: 'المجتمع',
    profile: 'الملف الشخصي',
    settings: 'الإعدادات',
    soon: 'قريبًا',
    soonHint: 'متاح في تحديث لاحق',
    menu: 'طي القائمة الجانبية أو توسيعها',
    open: 'فتح القائمة',
    close: 'إغلاق القائمة',
    search: 'ابحث في الكورسات والصفحات',
    searchTitle: 'البحث السريع',
    courses: 'كورسات المسار',
    pages: 'انتقال سريع',
    noResults: 'لا توجد نتائج مطابقة',
    noResultsHint: 'جرّب HTML أو React أو خارطة التعلم.',
    language: 'Switch to English',
    toLight: 'التبديل إلى المظهر الفاتح',
    toDark: 'التبديل إلى المظهر الداكن',
    motion: 'تقليل الحركة',
    mascot: 'رفيق المذاكرة',
    mascotTip:
      'الخطوات الصغيرة تصنع الفرق. افتح خارطة التعلم وتابع من حيث توقفت.',
    hideMascot: 'إخفاء رفيق المذاكرة',
    showMascot: 'إظهار رفيق المذاكرة',
    account: 'الحساب',
  },
} as const;

function useIsMac() {
  const [mac, setMac] = useState(false);
  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
  }, []);
  return mac;
}

export function Shell({
  locale,
  theme,
  motion,
  signedIn,
  children,
}: {
  locale: Locale;
  theme: Theme;
  motion: Motion;
  signedIn: boolean;
  children: ReactNode;
}) {
  const t = content[locale];
  const s = shellCopy[locale];
  const pathname = usePathname();
  const router = useRouter();
  const publicRoute = isPublicRoute(pathname);
  const [expanded, setExpanded] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  // Browser-side hide preference; unknown until mounted so nothing flashes.
  const [mascot, setMascot] = useState<'unknown' | 'shown' | 'hidden'>(
    'unknown',
  );
  const [mascotOpen, setMascotOpen] = useState(false);
  const mascotButton = useRef<HTMLButtonElement>(null);
  const mascotFocus = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const mac = useIsMac();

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
    const reread = () => {
      let hidden = false;
      try {
        hidden = window.localStorage.getItem(mascotStorageKey) === '1';
      } catch {
        // Blocked storage: show the mascot; hiding lasts for this page only.
      }
      setMascot(hidden ? 'hidden' : 'shown');
    };
    reread();
    // The settings page (same tab) and other tabs can change the choice.
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === mascotStorageKey) reread();
    };
    window.addEventListener(mascotChangeEvent, reread);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(mascotChangeEvent, reread);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  useEffect(() => {
    // Keep keyboard focus on the mascot control after hiding or showing it.
    if (!mascotFocus.current) return;
    mascotFocus.current = false;
    mascotButton.current?.focus();
  }, [mascot]);
  useEffect(() => {
    setDrawerOpen(false);
    setSearchOpen(false);
    if (canvas.current) canvas.current.scrollTop = 0;
  }, [pathname]);
  useEffect(() => {
    if (publicRoute) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setDrawerOpen(false);
        setSearchOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [publicRoute]);
  useEffect(() => {
    if (!drawerOpen) return;
    sidebar.current?.querySelector<HTMLElement>('a[href], button')?.focus();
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
  function setMascotHidden(hidden: boolean) {
    try {
      if (hidden) window.localStorage.setItem(mascotStorageKey, '1');
      else window.localStorage.removeItem(mascotStorageKey);
    } catch {
      // Storage can be blocked; the choice then lasts for this page only.
    }
    mascotFocus.current = true;
    setMascotOpen(false);
    setMascot(hidden ? 'hidden' : 'shown');
  }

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
  const themeToggle = (
    <IconButton
      label={theme === 'light' ? s.toDark : s.toLight}
      onClick={() => save('elzero-theme', theme === 'light' ? 'dark' : 'light')}
    >
      <span
        className={`design-icon design-icon-theme-${theme === 'light' ? 'dark' : 'light'}`}
        aria-hidden="true"
      />
    </IconButton>
  );
  // The language buttons name the other language in that language. Their
  // accessible name starts with the visible text (WCAG 2.5.3 Label in Name),
  // so a voice user can say what they see.
  const otherLocale = locale === 'ar' ? 'en' : 'ar';
  const languageName = (mark: string) =>
    `${mark}${otherLocale === 'ar' ? '، ' : ', '}${s.language}`;
  const languageMark = locale === 'ar' ? 'EN' : 'ع';
  const publicLanguageMark = locale === 'ar' ? 'EN' : 'عربي';
  const languageToggle = (
    <IconButton
      label={languageName(languageMark)}
      className="language-toggle"
      lang={otherLocale}
      onClick={() => save('elzero-locale', otherLocale)}
    >
      {languageMark}
    </IconButton>
  );

  if (publicRoute)
    return (
      <>
        <a className="skip" href="#main">
          {t.skip}
        </a>
        <div
          className={`app-frame public-shell${pathname === '/' ? ' welcome-shell' : ''}`}
        >
          <header className="site-header">
            <div className="header-inner">
              {brand}
              <div className="preferences shell-preferences">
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
                    aria-label={languageName(publicLanguageMark)}
                    lang={otherLocale}
                    onClick={() => save('elzero-locale', otherLocale)}
                  >
                    {publicLanguageMark}
                  </button>
                </div>
                {/* A signed-out visitor on /login has nothing here: no sign-in
                    link on the sign-in page itself, so no empty account area
                    to add a trailing gap after the preferences (#89). */}
                {signedIn ? (
                  <div className="account">
                    <span>{t.signedIn}</span>
                    <Link href="/dashboard">{s.dashboard}</Link>
                    <form method="post" action="/auth/sign-out">
                      <button type="submit">{t.signOut}</button>
                    </form>
                  </div>
                ) : pathname !== '/login' ? (
                  <div className="account">
                    <Link href="/login">{t.signIn}</Link>
                    {pathname === '/' && (
                      <Link className="public-start" href="/onboarding">
                        {locale === 'ar' ? 'ابدأ مجانًا' : 'Get started'}
                      </Link>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          </header>
          <main id="main" tabIndex={-1}>
            {children}
          </main>
          <footer>{t.footer}</footer>
        </div>
      </>
    );

  const navEntry = (item: NavItem, label: string) => {
    if (!item.href)
      return (
        <span
          className="nav-item is-unavailable"
          aria-disabled="true"
          title={`${label} — ${s.soonHint}`}
        >
          <span className="shell-icon">
            <AppIcon name={item.icon} />
          </span>
          <span className="shell-nav-label">{label}</span>
          <span className="nav-soon">{s.soon}</span>
          <span className="ui-visually-hidden">{s.soonHint}</span>
        </span>
      );
    const active = isActiveRoute(pathname, item.href);
    return (
      <Link
        className="nav-item"
        href={item.href}
        aria-current={active ? 'page' : undefined}
        title={label}
      >
        <span className="shell-icon">
          <AppIcon name={item.icon} variant={active ? 'filled' : 'outline'} />
        </span>
        <span className="shell-nav-label">{label}</span>
      </Link>
    );
  };

  // The settings page (#85a).
  const config = navEntry({ icon: 'settings', href: '/settings' }, s.settings);

  return (
    <>
      <a className="skip" href="#main">
        {t.skip}
      </a>
      <div className={`academy-shell${expanded ? ' is-expanded' : ''}`}>
        <header className="academy-topbar">
          <button
            ref={trigger}
            className="ui-icon-button menu-trigger"
            type="button"
            aria-label={mobile ? (drawerOpen ? s.close : s.open) : s.menu}
            title={mobile ? (drawerOpen ? s.close : s.open) : s.menu}
            aria-controls="app-navigation"
            aria-expanded={mobile ? drawerOpen : expanded}
            onClick={() =>
              mobile ? setDrawerOpen(!drawerOpen) : setExpanded(!expanded)
            }
          >
            <AppIcon name="menu" size={22} />
          </button>
          {brand}
          <button
            type="button"
            className="search-trigger"
            aria-haspopup="dialog"
            aria-keyshortcuts="Meta+K Control+K"
            onClick={() => setSearchOpen(true)}
          >
            <AppIcon name="search" size={20} />
            <span className="search-trigger-text">{s.search}</span>
            <kbd className="search-kbd" aria-hidden="true" dir="ltr">
              {mac ? '⌘K' : 'Ctrl K'}
            </kbd>
          </button>
          <div className="topbar-actions">
            {mascot === 'shown' && (
              <button
                ref={mascotButton}
                type="button"
                className="ui-icon-button mascot-launcher"
                aria-label={s.mascot}
                title={s.mascot}
                aria-haspopup="dialog"
                onClick={() => setMascotOpen(true)}
              >
                <Mascot size={30} />
              </button>
            )}
            {mascot === 'hidden' && (
              <button
                ref={mascotButton}
                type="button"
                className="ui-icon-button mascot-toggle"
                aria-label={s.showMascot}
                title={s.showMascot}
                onClick={() => setMascotHidden(false)}
              >
                <Mascot size={24} variant="outline" />
              </button>
            )}
            {languageToggle}
            {themeToggle}
            <IconButton
              icon="motion"
              label={s.motion}
              aria-pressed={motion === 'reduce'}
              className="motion-toggle"
              onClick={() =>
                save('elzero-motion', motion === 'reduce' ? 'system' : 'reduce')
              }
            />
          </div>
        </header>
        <div className="academy-body">
          {mobile && drawerOpen && (
            <button
              className="drawer-backdrop"
              aria-label={s.close}
              tabIndex={-1}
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
                  type="button"
                  className="ui-icon-button drawer-close"
                  aria-label={s.close}
                  title={s.close}
                  onClick={dismiss}
                >
                  <AppIcon name="close" size={20} />
                </button>
              )}
              <nav aria-label={t.nav} className="shell-nav">
                {navGroups.map((group, index) => (
                  <ul key={index} className="nav-group">
                    {group.map((item) => (
                      <li key={item.icon}>
                        {navEntry(item, s[item.icon as keyof typeof s])}
                      </li>
                    ))}
                  </ul>
                ))}
              </nav>
              <div className="sidebar-bottom">
                <ul className="nav-group">
                  <li>
                    {navEntry({ icon: 'user', href: '/profile' }, s.profile)}
                  </li>
                  <li>{config}</li>
                </ul>
                <div
                  className="sidebar-account"
                  aria-label={s.account}
                  role="group"
                >
                  {signedIn ? (
                    <>
                      <Link
                        className="nav-item"
                        href="/onboarding"
                        title={t.learningSetup}
                      >
                        <span className="shell-icon shell-avatar">
                          <AppIcon name="user" size={22} />
                        </span>
                        <span className="shell-nav-label">
                          {t.learningSetup}
                          <small>{t.signedIn}</small>
                        </span>
                      </Link>
                      <form method="post" action="/auth/sign-out">
                        <button
                          type="submit"
                          className="nav-item"
                          title={t.signOut}
                        >
                          <span className="shell-icon">
                            <AppIcon name="logout" className="flip-rtl" />
                          </span>
                          <span className="shell-nav-label">{t.signOut}</span>
                        </button>
                      </form>
                    </>
                  ) : (
                    <Link className="nav-item" href="/login" title={t.signIn}>
                      <span className="shell-icon shell-avatar">
                        <AppIcon name="user" size={22} />
                      </span>
                      <span className="shell-nav-label">{t.signIn}</span>
                    </Link>
                  )}
                </div>
              </div>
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
      <ModalDialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title={s.searchTitle}
        hideTitle
        closeLabel={s.close}
        className="search-modal"
      >
        <QuickSearch locale={locale} onNavigate={() => setSearchOpen(false)} />
      </ModalDialog>
      <ModalDialog
        open={mascotOpen}
        onClose={() => setMascotOpen(false)}
        title={s.mascot}
        closeLabel={s.close}
        className="mascot-dialog"
      >
        <div className="mascot-sheet">
          <Mascot size={64} />
          <p>{s.mascotTip}</p>
          <div className="mascot-actions">
            <Link
              className="ui-button ui-button-tonal"
              href="/roadmap"
              onClick={() => setMascotOpen(false)}
            >
              {s.roadmap}
            </Link>
            <Button variant="text" onClick={() => setMascotHidden(true)}>
              {s.hideMascot}
            </Button>
          </div>
        </div>
      </ModalDialog>
    </>
  );
}

function QuickSearch({
  locale,
  onNavigate,
}: {
  locale: Locale;
  onNavigate: () => void;
}) {
  const s = shellCopy[locale];
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const all = useMemo(() => searchItems(locale), [locale]);
  const results = filterSearch(all, query);
  const groups = (['courses', 'pages'] as const)
    .map((group) => ({
      group,
      items: results.filter((item) => item.group === group),
    }))
    .filter((group) => group.items.length);
  const ordered = groups.flatMap((group) => group.items);
  const current = ordered[Math.min(active, ordered.length - 1)];

  function onKey(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!ordered.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((index) => (index + step + ordered.length) % ordered.length);
    } else if (event.key === 'Enter' && current) {
      event.preventDefault();
      onNavigate();
      router.push(current.href);
    }
  }
  useEffect(() => {
    document
      .getElementById(`search-${current?.id}`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [current?.id]);

  return (
    <div className="quick-search">
      <div className="search-modal-bar">
        <AppIcon name="search" size={20} />
        <input
          data-autofocus
          type="text"
          role="combobox"
          aria-label={s.search}
          aria-expanded={ordered.length > 0}
          aria-controls="quick-search-results"
          aria-activedescendant={current ? `search-${current.id}` : undefined}
          aria-autocomplete="list"
          placeholder={s.search}
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKey}
        />
      </div>
      <div
        className="search-results"
        id="quick-search-results"
        role="listbox"
        aria-label={s.searchTitle}
      >
        {groups.length === 0 ? (
          <div className="search-empty" role="presentation">
            <AppIcon name="search" />
            <strong>{s.noResults}</strong>
            <span>{s.noResultsHint}</span>
          </div>
        ) : (
          groups.map(({ group, items }) => (
            <div key={group} role="group" aria-label={s[group]}>
              <div className="search-group-label" aria-hidden="true">
                {s[group]} ({items.length})
              </div>
              {items.map((item) => (
                <Link
                  key={item.id}
                  id={`search-${item.id}`}
                  role="option"
                  aria-selected={item.id === current?.id}
                  tabIndex={-1}
                  className="search-result"
                  href={item.href}
                  onClick={onNavigate}
                  onMouseMove={() => setActive(ordered.indexOf(item))}
                >
                  <span
                    className="search-result-icon"
                    data-course={item.course}
                    aria-hidden="true"
                  >
                    {item.course ? (
                      <CourseIcon name={item.course} />
                    ) : (
                      <AppIcon
                        name={
                          item.href === '/dashboard'
                            ? 'dashboard'
                            : item.href === '/roadmap'
                              ? 'roadmap'
                              : 'tune'
                        }
                      />
                    )}
                  </span>
                  <span className="search-result-text">
                    <span dir={item.course ? 'ltr' : undefined}>
                      {item.label}
                    </span>
                    <small dir={item.hint.startsWith('/') ? 'ltr' : undefined}>
                      {item.hint}
                    </small>
                  </span>
                </Link>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
