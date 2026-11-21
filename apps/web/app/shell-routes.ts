export function isPublicRoute(pathname: string): boolean {
  return ['/', '/login', '/onboarding'].includes(pathname);
}

export function isActiveRoute(pathname: string, href: string): boolean {
  return pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
}
