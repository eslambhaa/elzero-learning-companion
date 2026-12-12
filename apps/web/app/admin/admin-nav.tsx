import Link from 'next/link';
import type { AdminMeResponse } from '@elzero/shared';
import type { Locale } from '../preferences';
import { adminRolesCopy } from './roles-copy';

export type AdminSection = 'content' | 'roles' | 'audit';
type Roles = AdminMeResponse['roles'];

const order: (keyof Roles)[] = [
  'admin',
  'editor',
  'publisher',
  'reviewer',
  'moderator',
];

// Admin sub-navigation (#37, 37a): Content for editors and publishers, Roles
// and Audit log for admins, from GET /v1/admin/me, plus a badge per held
// role. It only hides what the API would refuse anyway.
export function AdminNav({
  locale,
  roles,
  current,
}: {
  locale: Locale;
  roles: Roles;
  current: AdminSection;
}) {
  const t = adminRolesCopy[locale];
  const tabs: { section: AdminSection; href: string; label: string }[] = [];
  if (roles.editor || roles.publisher)
    tabs.push({ section: 'content', href: '/admin', label: t.nav.content });
  if (roles.admin) {
    tabs.push({ section: 'roles', href: '/admin/roles', label: t.nav.roles });
    tabs.push({ section: 'audit', href: '/admin/audit', label: t.nav.audit });
  }
  const held = order.filter((role) => roles[role]);
  return (
    <div className="admin-subnav">
      {tabs.length > 0 && (
        <nav aria-label={t.nav.label}>
          <ul role="list">
            {tabs.map((tab) => (
              <li key={tab.section}>
                <Link
                  href={tab.href}
                  aria-current={tab.section === current ? 'page' : undefined}
                >
                  {tab.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {held.length > 0 && (
        <p className="admin-badges">
          <span className="visually-hidden">{t.nav.held}</span>
          {held.map((role) => (
            <span key={role} className="admin-badge">
              {t.roles[role]}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

// The refusal on /admin/roles and /admin/audit: sign in, or not an admin.
export function AdminRefusal({
  locale,
  error,
  next,
}: {
  locale: Locale;
  error: 'unauthenticated' | 'forbidden' | 'unavailable';
  next: string;
}) {
  const t = adminRolesCopy[locale];
  return (
    <p className="alert" role="alert">
      {t.errors[error]}{' '}
      {error === 'unauthenticated' && (
        <Link href={`/login?next=${encodeURIComponent(next)}`}>{t.signIn}</Link>
      )}
    </p>
  );
}
