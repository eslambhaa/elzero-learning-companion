// The public certificate verification pages need no sign-in, like the
// welcome, login and onboarding pages.
export function isPublicRoute(pathname: string): boolean {
  return (
    ['/', '/login', '/onboarding'].includes(pathname) ||
    pathname === '/certificates/verify' ||
    pathname.startsWith('/certificates/verify/')
  );
}

export function isActiveRoute(pathname: string, href: string): boolean {
  return pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
}
