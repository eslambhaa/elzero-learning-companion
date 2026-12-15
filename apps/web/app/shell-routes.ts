// The public certificate verification pages need no sign-in, like the
// welcome, login and onboarding pages.
export function isPublicRoute(pathname: string): boolean {
  return (
    ['/', '/login', '/onboarding'].includes(pathname) ||
    pathname === '/certificates/verify' ||
    pathname.startsWith('/certificates/verify/') ||
    // A shared certificate link (#128, 36c).
    pathname.startsWith('/certificates/share/')
  );
}

export function isActiveRoute(pathname: string, href: string): boolean {
  return pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
}
